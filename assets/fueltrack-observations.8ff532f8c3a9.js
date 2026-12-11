/* Exact-day observations. Current catalogue metadata is not an archive replay. */
(function(global) {
  'use strict';
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);
  const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  const price = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const fuels = ['ai_92','ai_95','diesel'];
  function validIndex(value, generation) {
    return id(generation) && object(value) && value.schemaVersion==='1.0' && value.siteGeneration===generation && [undefined,'gzip'].includes(value.dayCompression) && Array.isArray(value.dates) && value.dates.every(day) && value.dates.every((value,i,values)=>!i || value>values[i-1]);
  }
  function validSnapshot(value,generation,date) {
    if (!day(date) || !id(generation) || !object(value) || value.schemaVersion!=='1.0' || value.siteGeneration!==generation || value.date!==date || !object(value.stationPrices) || !object(value.networks) || !object(value.regions)) return false;
    if (!Object.entries(value.stationPrices).every(([key,row])=>typeof key==='string' && /^[a-zA-Z0-9_-]+:[^\s\u0000-\u001f]+$/.test(key) && object(row) && object(row.prices) && Object.entries(row.prices).every(([fuel,value])=>fuels.includes(fuel) && price(value)) && Array.isArray(row.additionalPrices) && row.additionalPrices.every(product=>object(product) && price(product.price)) && (row.observedAt===null || typeof row.observedAt==='string'))) return false;
    if (!Object.entries(value.networks).every(([network,row])=>id(network) && object(row) && object(row.fuels) && Object.entries(row.fuels).every(([fuel,record])=>[...fuels,...fuels.map(f=>' '+f+'_premium')].map(f=>f.trim()).includes(fuel) && object(record) && price(record.avg) && (record.min===null || price(record.min)) && (record.max===null || price(record.max)) && (record.stations===null || Number.isSafeInteger(record.stations) && record.stations>=0)))) return false;
    return Object.entries(value.regions).every(([fuel,rows])=>[...fuels,...fuels.map(f=>f+'_premium')].includes(fuel) && Array.isArray(rows) && new Set(rows.map(row=>row.id)).size===rows.length && rows.every(row=>object(row) && Number.isSafeInteger(row.id) && row.id>0 && typeof row.name==='string' && price(row.price) && row.includedInDefaultAggregates===true));
  }
  function clipHistory(history,date) {
    return Object.fromEntries(Object.entries(history || {}).map(([entity,products])=>[entity,Object.fromEntries(Object.entries(products).map(([fuel,points])=>[fuel,points.filter(point=>point[0]<=date)]))]));
  }
  function applySnapshot(latest,snapshot) {
    if (!validSnapshot(snapshot,latest.meta.siteGeneration,snapshot.date)) throw new Error('Invalid observation snapshot');
    const result = structuredClone(latest);
    result.meta.observationDate=snapshot.date;
    result.meta.networkDate=result.meta.regionalDate=snapshot.date;
    result.stations=result.stations.map(station=>({...station,prices:snapshot.stationPrices[station.key]?.prices || {},additionalPrices:snapshot.stationPrices[station.key]?.additionalPrices || [],observedAt:snapshot.stationPrices[station.key]?.observedAt || ''}));
    result.networks=result.networks.map(network=>({...network,fuels:snapshot.networks[network.key]?.fuels || {},latestDate:snapshot.networks[network.key]?snapshot.date:null,sourceName:snapshot.networks[network.key]?.sourceName || '',catalogCollection:null}));
    result.regions=snapshot.regions;
    result.networkHistory=clipHistory(latest.networkHistory,snapshot.date);
    result.regionHistory=clipHistory(latest.regionHistory,snapshot.date);
    if (Object.hasOwn(latest,'stationHistory')) result.stationHistory=clipHistory(latest.stationHistory,snapshot.date);
    return result;
  }
  function createClient(generation) {
    if (!id(generation)) throw new Error('Invalid observation generation');
    const base=`observation-snapshots/generations/${generation}`, cache=new Map();
    const read = (path,validate,signal,compression) => global.fetch(`${base}/${path}`, signal ? {signal} : undefined)
      .then(response=>{if(!response.ok)throw new Error('Observations unavailable');return compression ? global.FuelTrackJSON.readResponse(response,compression) : response.json();})
      .then(value=>{if(!validate(value))throw new Error('Observation schema mismatch');return value;});
    async function load(path,validate,signal,compression) {
      // A caller-owned abort must not cancel other subscribers to the shared cache.
      if (signal) return read(path,validate,signal,compression);
      if (!cache.has(path)) {
        const pending=read(path,validate,undefined,compression).catch(error=>{cache.delete(path);throw error;});
        cache.set(path,pending);
      }
      return cache.get(path);
    }
    const loadIndex=()=>load('index.json',value=>validIndex(value,generation));
    return {loadIndex,loadDate:async(date,signal)=>{
      if(!day(date))throw new Error('Invalid observation date');
      const index=await loadIndex();
      if(signal?.aborted)throw new DOMException('Aborted','AbortError');
      if(!index.dates.includes(date))throw new Error('Observation date not indexed');
      return load(`days/${date}.json${index.dayCompression ? '.gz' : ''}`,value=>validSnapshot(value,generation,date),signal,index.dayCompression);
    }};
  }
  const api={validIndex,validSnapshot,applySnapshot,clipHistory,createClient};
  if(typeof module!=='undefined' && module.exports)module.exports=api;
  global.FuelTrackObservations=api;
})(typeof window==='undefined'?globalThis:window);
