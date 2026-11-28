(function (global) {
  'use strict';

  const SCHEMA_VERSION = '1.0';

  class PriceHistoryDataError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'PriceHistoryDataError';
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

  class FuelTrackPriceHistoryClient {
    constructor({baseUrl = 'fuel-prices', siteGeneration = ''} = {}) {
      this.baseUrl = String(baseUrl).replace(/\/$/, '');
      this.siteGeneration = String(siteGeneration);
      this.indexPromise = null;
      this.shardCache = new Map();
    }

    async fetchJson(relativeUrl, signal, notFoundCode) {
      const response = await fetch(`${this.baseUrl}/${relativeUrl}`, {
        signal,
        cache: 'no-cache',
      });
      if (response.status === 404) {
        throw new PriceHistoryDataError(
          notFoundCode,
          `Price history data is missing: ${relativeUrl}`,
        );
      }
      if (!response.ok) {
        throw new PriceHistoryDataError(
          'request_failed',
          `Price history request failed with HTTP ${response.status}`,
        );
      }
      return response.json();
    }

    ensureGeneration(payload) {
      if (payload.schemaVersion !== SCHEMA_VERSION) {
        throw new PriceHistoryDataError(
          'schema_mismatch',
          'Price history schema does not match the client',
        );
      }
      if (
        this.siteGeneration
        && payload.siteGeneration !== this.siteGeneration
      ) {
        throw new PriceHistoryDataError(
          'generation_mismatch',
          'Current prices and station history belong to different generations',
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
          return index;
        })().catch(error => {
          this.indexPromise = null;
          throw error;
        });
      }
      return this.indexPromise;
    }

    async loadStationHistory(stationKey, signal) {
      const index = await this.loadIndex();
      const bucket = stableBucket(stationKey, index.bucketCount || 256);
      if (!(index.buckets || []).includes(bucket)) return {};
      const cacheKey = `${index.siteGeneration}:${bucket}`;
      let shard = this.shardCache.get(cacheKey);
      if (!shard) {
        const relative = `generations/${index.siteGeneration}/${index.pattern}`
          .replace('{bucket}', bucket);
        shard = await this.fetchJson(relative, signal, 'shard_missing');
        this.ensureGeneration(shard);
        this.shardCache.set(cacheKey, shard);
      }
      return shard.stations?.[stationKey] || {};
    }
  }

  global.FuelTrackPriceHistory = {
    FuelTrackPriceHistoryClient,
    PriceHistoryDataError,
    stableBucket,
  };
})(window);
