(function (global) {
  'use strict';

  const SCHEMA_VERSION = '1.0';

  class AvailabilityDataError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'AvailabilityDataError';
      this.code = code;
    }
  }

  function stableBucket(stationKey, bucketCount = 256) {
    let value = 2166136261;
    const bytes = new TextEncoder().encode(String(stationKey));
    for (const byte of bytes) {
      value ^= byte;
      value = Math.imul(value, 16777619) >>> 0;
    }
    return (value % bucketCount).toString(16).padStart(2, '0');
  }

  class FuelTrackAvailabilityClient {
    constructor({baseUrl = 'fuel-availability', siteGeneration = ''} = {}) {
      this.baseUrl = String(baseUrl).replace(/\/$/, '');
      this.siteGeneration = siteGeneration;
      this.indexPromise = null;
      this.listPromise = null;
      this.latestCache = new Map();
      this.historyCache = new Map();
    }

    async fetchJson(relativeUrl, signal, notFoundCode = 'request_missing') {
      const response = await fetch(`${this.baseUrl}/${relativeUrl}`, {
        signal,
        cache: 'no-cache',
      });
      if (response.status === 404) {
        throw new AvailabilityDataError(
          notFoundCode,
          `Availability data is missing: ${relativeUrl}`,
        );
      }
      if (!response.ok) {
        throw new AvailabilityDataError(
          'request_failed',
          `Availability request failed with HTTP ${response.status}`,
        );
      }
      return response.json();
    }

    ensureGeneration(payload) {
      if (payload.schemaVersion !== SCHEMA_VERSION) {
        throw new AvailabilityDataError(
          'schema_mismatch',
          'Availability data schema does not match the client',
        );
      }
      if (
        this.siteGeneration
        && payload.siteGeneration !== this.siteGeneration
      ) {
        throw new AvailabilityDataError(
          'generation_mismatch',
          'Price and availability data belong to different generations',
        );
      }
    }

    async loadIndex() {
      if (!this.indexPromise) {
        this.indexPromise = (async () => {
          if (this.siteGeneration) {
            const index = await this.fetchJson(
              `generations/${encodeURIComponent(this.siteGeneration)}/index.json`,
              undefined,
              'package_incomplete',
            );
            this.ensureGeneration(index);
            return index;
          }
          // The index is shared by every station request. Do not bind this
          // shared promise to one station's AbortSignal: switching stations
          // must not abort the index load needed by the next card.
          const pointer = await this.fetchJson(
            'current.json',
            undefined,
            'package_missing',
          );
          this.ensureGeneration(pointer);
          const index = await this.fetchJson(
            pointer.index,
            undefined,
            'package_incomplete',
          );
          this.ensureGeneration(index);
          if (index.siteGeneration !== pointer.siteGeneration) {
            throw new AvailabilityDataError('generation_mismatch', 'Availability pointer and index differ');
          }
          this.siteGeneration = index.siteGeneration;
          return index;
        })().catch(error => {
          this.indexPromise = null;
          throw error;
        });
      }
      return this.indexPromise;
    }

    sourceForNetwork(index, network) {
      return (index.sources || []).find(source => (
        source.product_network === network || source.source_key === network
      )) || null;
    }

    async loadList() {
      if (!this.listPromise) {
        this.listPromise = (async () => {
          const index = await this.loadIndex();
          if (index.listPath !== 'list.json') {
            throw new AvailabilityDataError('list_missing', 'Availability list is not published');
          }
          const list = await this.fetchJson(
            `generations/${encodeURIComponent(index.siteGeneration)}/${index.listPath}`,
            undefined, 'list_missing',
          );
          this.ensureGeneration(list);
          if (JSON.stringify(list.fields) !== '["status","observedAt"]'
            || !list.stations || Array.isArray(list.stations) || typeof list.stations !== 'object') {
            throw new AvailabilityDataError('schema_mismatch', 'Invalid availability list');
          }
          for (const fuels of Object.values(list.stations)) {
            if (!fuels || Array.isArray(fuels) || typeof fuels !== 'object') {
              throw new AvailabilityDataError('schema_mismatch', 'Invalid station availability');
            }
            for (const [fuel, value] of Object.entries(fuels)) {
              if (!['ai_92', 'ai_95', 'diesel'].includes(fuel) || !Array.isArray(value)
                || value.length !== 2 || !['available', 'maybe_available', 'not_available', 'unknown'].includes(value[0])
                || (value[1] !== null && typeof value[1] !== 'string')) {
                throw new AvailabilityDataError('schema_mismatch', 'Invalid fuel availability');
              }
            }
          }
          return list;
        })().catch(error => {
          this.listPromise = null;
          throw error;
        });
      }
      return this.listPromise;
    }

    historyAvailable(index, network, bucket) {
      return (index.yearsByNetwork?.[network] || []).some(year => (
        index.historyBucketsByNetworkYear?.[network]?.[String(year)] || []
      ).includes(bucket));
    }

    async loadStationLatest(stationKey, network, signal) {
      const index = await this.loadIndex();
      const source = this.sourceForNetwork(index, network);
      if (index.state === 'empty') {
        return {
          records: [],
          source,
          supported: Boolean(source || (index.networks || []).includes(network)),
          packageEmpty: true,
        };
      }
      if (!(index.networks || []).includes(network) && !source) {
        return {records: [], source, supported: false, packageEmpty: false};
      }
      const bucket = stableBucket(stationKey, index.bucketCount || 256);
      const historyAvailable = this.historyAvailable(index, network, bucket);
      const publishedBuckets = index.latestBucketsByNetwork?.[network] || [];
      if (!publishedBuckets.includes(bucket)) {
        return {
          records: [],
          source,
          supported: true,
          packageEmpty: false,
          historyAvailable,
        };
      }
      const cacheKey = `${index.siteGeneration}:${network}:${bucket}`;
      let shard = this.latestCache.get(cacheKey);
      if (!shard) {
        const relative = `generations/${index.siteGeneration}/${index.latestPattern}`
          .replace('{network}', encodeURIComponent(network))
          .replace('{bucket}', bucket);
        shard = await this.fetchJson(relative, signal, 'shard_missing');
        this.ensureGeneration(shard);
        this.latestCache.set(cacheKey, shard);
      }
      return {
        records: shard.stations?.[stationKey] || [],
        source,
        supported: true,
        packageEmpty: false,
        historyAvailable,
      };
    }

    async loadStationHistory(stationKey, network, signal) {
      const index = await this.loadIndex();
      const years = index.yearsByNetwork?.[network] || [];
      if (!years.length) return [];
      const bucket = stableBucket(stationKey, index.bucketCount || 256);
      const collections = await Promise.all(years.map(async year => {
        const publishedBuckets = (
          index.historyBucketsByNetworkYear?.[network]?.[String(year)] || []
        );
        if (!publishedBuckets.includes(bucket)) return [];
        const cacheKey = `${index.siteGeneration}:${network}:${year}:${bucket}`;
        let shard = this.historyCache.get(cacheKey);
        if (!shard) {
          const relative = `generations/${index.siteGeneration}/${index.historyPattern}`
            .replace('{network}', encodeURIComponent(network))
            .replace('{year}', year)
            .replace('{bucket}', bucket);
          shard = await this.fetchJson(relative, signal, 'shard_missing');
          this.ensureGeneration(shard);
          this.historyCache.set(cacheKey, shard);
        }
        return shard.stations?.[stationKey] || [];
      }));
      const byProduct = new Map();
      for (const products of collections) {
        for (const product of products) {
          const key = `${product.sourceKey}:${product.sourceProductId}`;
          const current = byProduct.get(key) || {...product, points: []};
          current.points.push(...(product.points || []));
          byProduct.set(key, current);
        }
      }
      return [...byProduct.values()].map(product => ({
        ...product,
        points: product.points.sort((left, right) => left[0].localeCompare(right[0])),
      }));
    }
  }

  global.FuelTrackAvailability = {
    AvailabilityDataError,
    FuelTrackAvailabilityClient,
    stableBucket,
  };
})(window);
