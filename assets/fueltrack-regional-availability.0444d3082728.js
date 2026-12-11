/* Optional prepared regional counts. No geographic calculation or source calls. */
(function (global) {
  'use strict';
  const FUELS = ['ai_92', 'ai_95', 'diesel'];
  const LABELS = {ai_92: 'АИ-92', ai_95: 'АИ-95', diesel: 'ДТ'};
  const STATUSES = ['available', 'maybe_available', 'not_available', 'unknown'];
  const METHOD = 'coordinate_polygon_v1';
  const {downloadCsv} = typeof module !== 'undefined' && module.exports
    ? require('./fueltrack-csv.js') : global.FuelTrackCsv;
  const indexCache = new Map(), networkCache = new Map(), mounts = new WeakMap();
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));

  function instant(value) {
    if (typeof value !== 'string') return null;
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/);
    if (!match) return null;
    const [, year, month, day, hour, minute, second, fraction = '', zone] = match;
    if (+year < 1 || +month < 1 || +month > 12 || +day < 1 || +day > new Date(Date.UTC(+year, +month, 0)).getUTCDate() || +hour > 23 || +minute > 59 || +second > 59) return null;
    if (zone !== 'Z' && (+zone.slice(1, 3) > 23 || +zone.slice(4, 6) > 59)) return null;
    const milliseconds = Date.parse(value);
    if (!Number.isFinite(milliseconds)) return null;
    // Preserve sub-millisecond ordering from Python's source timestamps.
    return BigInt(Math.floor(milliseconds / 1000)) * 1000000000n + BigInt(fraction.padEnd(9, '0'));
  }

  function validIndex(index, generation) {
    if (!identifier(generation) || !object(index) || index.schemaVersion !== '1.0' || index.siteGeneration !== generation || !Array.isArray(index.networks) || !Array.isArray(index.regionalNetworks)) return false;
    return index.networks.every(identifier) && new Set(index.networks).size === index.networks.length && new Set(index.regionalNetworks).size === index.regionalNetworks.length && index.regionalNetworks.every(network => identifier(network) && index.networks.includes(network));
  }

  function validPayload(payload, generation, network) {
    // Network1.1 changes only the sibling price-distribution product. The
    // regional structure is unchanged; validate it fully for either wrapper.
    if (!identifier(generation) || !identifier(network) || !object(payload) || !['1.0','1.1'].includes(payload.schemaVersion) || payload.siteGeneration !== generation || payload.network !== network) return false;
    const regional = payload.regionalAvailability;
    if (!object(regional) || !object(regional.mapping) || !Array.isArray(regional.regions)) return false;
    const mapping = regional.mapping;
    if (mapping.method !== METHOD || !['catalogStations', 'assignedStations', 'unassignedStations'].every(key => integer(mapping[key])) || mapping.assignedStations + mapping.unassignedStations !== mapping.catalogStations) return false;
    const seen = new Set(), regionIds = new Set();
    let assigned = 0;
    for (const region of regional.regions) {
      if (!object(region) || !Object.hasOwn(region, 'regionId') || (region.regionId !== null && (!integer(region.regionId) || region.regionId === 0)) || regionIds.has(region.regionId) || typeof region.regionName !== 'string' || !region.regionName.trim()) return false;
      regionIds.add(region.regionId);
      if (!Array.isArray(region.stationKeys) || !integer(region.stations) || region.stations !== region.stationKeys.length) return false;
      for (const key of region.stationKeys) {
        if (typeof key !== 'string' || !key.startsWith(network + ':') || key.length <= network.length + 1 || /[\s\u0000-\u001f]/.test(key) || seen.has(key)) return false;
        seen.add(key);
      }
      if (region.regionId !== null) assigned += region.stations;
      if (!object(region.fuels) || Object.keys(region.fuels).length !== FUELS.length || !FUELS.every(fuel => Object.hasOwn(region.fuels, fuel))) return false;
      for (const fuel of FUELS) {
        const row = region.fuels[fuel];
        if (!object(row) || ![...STATUSES, 'observed', 'known'].every(key => integer(row[key]))) return false;
        const definite = row.available + row.not_available, indicated = definite + row.maybe_available;
        if (row.known !== definite || indicated + row.unknown !== region.stations || row.observed < indicated || row.observed > region.stations) return false;
        if (!Object.hasOwn(row, 'oldestObservedAt') || !Object.hasOwn(row, 'newestObservedAt')) return false;
        if (!row.observed) {
          if (row.oldestObservedAt !== null || row.newestObservedAt !== null) return false;
        } else {
          const oldest = instant(row.oldestObservedAt), newest = instant(row.newestObservedAt);
          if (oldest === null || newest === null || oldest > newest) return false;
        }
      }
    }
    return seen.size === mapping.catalogStations && assigned === mapping.assignedStations;
  }

  function cachedJSON(cache, key, path, validate, compression) {
    if (!cache.has(key)) {
      const request = global.fetch(path).then(response => {
        if (!response.ok) throw new Error('HTTP');
        return compression ? (typeof module !== 'undefined' && module.exports ? require('./fueltrack-json.js') : global.FuelTrackJSON).readResponse(response,compression) : response.json();
      }).then(payload => {
        if (!validate(payload)) throw new Error('schema');
        return payload;
      }).catch(error => {
        if (cache.get(key) === request) cache.delete(key);
        throw error;
      });
      cache.set(key, request);
    }
    return cache.get(key);
  }

  function dateLabel(value) {
    if (!value || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return 'Нет даты';
    const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
    const date = new Date(hasOffset ? value : value.slice(0,10)+'T00:00:00Z');
    if (Number.isNaN(date.getTime())) return 'Нет даты';
    const parts = new Intl.DateTimeFormat('ru-RU', {timeZone:hasOffset?'Europe/Moscow':'UTC',day:'numeric',month:'long',year:'numeric',...(hasOffset?{hour:'2-digit',minute:'2-digit'}:{})}).formatToParts(date);
    const part = type => parts.find(p=>p.type===type)?.value;
    return `${part('day')} ${part('month')} ${part('year')}`+(hasOffset?`, ${part('hour')}:${part('minute')} мск`:'');
  }
  function calendarDay(value, short=false) {
    return new Date(value+'T00:00:00Z').toLocaleDateString('ru-RU',{timeZone:'UTC',day:'numeric',month:short?'short':'long',...(short?{}:{year:'numeric'})}).replace(/\s+г\.$/,'');
  }

  const matrixHeaders = ['Регион', 'Топливо', 'АЗС каталога', 'Есть', 'Возможно, есть', 'Нет', 'Нет сведений', 'Есть наблюдение', 'Определённый статус (есть/нет)', 'Начало наблюдений', 'Последнее наблюдение'];
  function matrixRows(regions, selectedFuel = null) {
    return regions.flatMap(region => FUELS.filter(fuel => !selectedFuel || fuel === selectedFuel).map(fuel => {
      const value = region.fuels[fuel];
      return [region.regionName, LABELS[fuel], region.stations, value.available, value.maybe_available, value.not_available, value.unknown, value.observed, value.known, value.oldestObservedAt, value.newestObservedAt];
    }));
  }

  function downloadMatrix(regions, networkName, filename, selectedFuel = null, historical = false) {
    downloadCsv([
      ['Сеть', ...matrixHeaders.map((header,i)=>historical && i===2?'Наблюдавшиеся АЗС':header)],
      ...matrixRows(regions, selectedFuel).map(row => [networkName, ...row]),
    ], filename);
  }

  const style = `<style>
    .ft-regional-section{margin:1rem 0}.ft-regional-section>summary{cursor:pointer;padding:.6rem 0}
    .ft-regional-controls{display:flex;align-items:end;gap:.75rem;flex-wrap:wrap;margin:1rem 0}
    .ft-regional-label{display:grid;gap:.35rem;min-width:0;max-width:100%;font-weight:600}
    .ft-regional-select-shell{position:relative;display:flex;min-width:0;max-width:100%}
    .ft-regional-select-shell::after{content:'';position:absolute;right:17px;top:50%;width:7px;height:7px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:translateY(-65%) rotate(45deg);pointer-events:none}
    .ft-regional-select{box-sizing:border-box;appearance:none;width:100%;min-width:0;min-height:44px;max-width:100%;padding:.65rem 44px .65rem .75rem;border:1px solid #aeb8bd;border-radius:6px;background:#fff;color:#182a32;font:inherit}
    .ft-regional-action{min-height:44px;padding:.65rem .85rem;border:1px solid #aeb8bd;border-radius:6px;background:#fff;color:#182a32;font:inherit;cursor:pointer}
    .ft-regional-scroll{max-width:100%;overflow-x:auto}.ft-regional-table{width:100%;border-collapse:collapse;font-size:.875rem}
    .ft-regional-table th,.ft-regional-table td{text-align:left;padding:.6rem .7rem;border-bottom:1px solid #dde2e4;vertical-align:top}
    .ft-regional-table caption{text-align:left;font-weight:600;padding:.5rem 0}.ft-regional-note{max-width:80ch;line-height:1.55}
    .ft-regional-select:focus-visible,.ft-regional-action:focus-visible,.ft-regional-scroll:focus-visible{outline:3px solid #236b9b;outline-offset:2px}
    .ft-region-picker{width:min(100%,420px)}.ft-region-picker>summary{min-height:44px;box-sizing:border-box;padding:.7rem;border:1px solid #aeb8bd;border-radius:6px;cursor:pointer}
    .ft-region-choices{max-height:260px;overflow-y:auto;display:grid;margin:.5rem 0;border:0;padding:0}
    .ft-region-choice{display:flex;gap:.6rem;align-items:center;min-height:44px;padding:0 .5rem;cursor:pointer}.ft-region-choice input{width:18px;height:18px;flex-shrink:0}
    .ft-region-search{box-sizing:border-box;width:100%;min-height:44px;padding:.6rem;margin-top:.5rem;font:inherit}
    .ft-heatmap{min-width:0;table-layout:fixed}
    .ft-heatmap th{font:600 .875rem/1.4 var(--font-body,system-ui,sans-serif);text-transform:none;letter-spacing:normal;white-space:normal}
    .ft-heatmap th:first-child{width:52%;overflow-wrap:anywhere}
    .ft-heatmap td{text-align:center;font-variant-numeric:tabular-nums;font-weight:600}
    .ft-heatmap th:not(:first-child){text-align:center}
    [data-ft-regional-heatmap]>h3{padding:1rem;margin:0;font-size:1rem}
    @media(max-width:600px){
      .ft-heatmap th,.ft-heatmap td{padding:.6rem .35rem}
      .ft-heatmap th:first-child{width:46%;overflow-wrap:break-word}
      .ft-heatmap th:not(:first-child){white-space:nowrap}
    }
  </style>`;

  function renderTable(regions, selectedFuel = null, historical = false) {
    const indices = selectedFuel ? [0,2,3,4,5,6,9,10] : matrixHeaders.map((_,i) => i);
    const headers = indices.map(i => historical && i===2?'Наблюдавшиеся АЗС':matrixHeaders[i]);
    const rows = matrixRows(regions, selectedFuel).map(row => indices.map(i => i >= 9 ? dateLabel(row[i]) : row[i]));
    return `<div class="ft-regional-scroll" tabindex="0" role="region" aria-label="Таблица наличия по регионам"><table class="ft-regional-table comparison-table"><caption>${selectedFuel ? `Наличие ${LABELS[selectedFuel]} по регионам` : 'Последние сохранённые статусы по регионам и топливу'}</caption><thead><tr>${headers.map(header => `<th scope="col">${escape(header)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map((value, index) => index === 0 ? `<th scope="row">${escape(value)}</th>` : `<td data-label="${escape(headers[index])}">${escape(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function scopeSummary(regions, fuel) {
    const rows = matrixRows(regions, fuel);
    const oldest = rows.map(r => r[9]).filter(Boolean).sort((a,b)=>Date.parse(a)-Date.parse(b))[0] || null;
    const newest = rows.map(r => r[10]).filter(Boolean).sort((a,b)=>Date.parse(b)-Date.parse(a))[0] || null;
    return {stations:regions.reduce((sum,r)=>sum+r.stations,0), oldest, newest};
  }

  const regionKey = region => region.regionId === null ? 'unknown' : String(region.regionId);
  function scopeRegions(regions, keys) {
    return !keys.length ? regions : regions.filter(region => keys.includes(regionKey(region)));
  }
  const STATUS_LABELS = {available:'Есть', not_available:'Нет', maybe_available:'Возможно, есть', unknown:'Нет сведений'};
  function validHistoryDay(value,generation,network,day) {
    if (network!=='gazprom' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !object(value) || value.schemaVersion!=='1.0' || value.siteGeneration!==generation || value.network!==network || value.sourceKey!=='gazprom' || value.sourceName!=='gpnbonus_api' || value.productNetwork!=='gazprom' || value.snapshotDate!==day || value.cohortBasis!=='observed_stations_on_selected_day' || !['partial','full','unknown'].includes(value.completeness) || !object(value.mapping) || !integer(value.mapping.observedStations) || !Array.isArray(value.stations)) return false;
    const regional={mapping:{...value.mapping,catalogStations:value.mapping.observedStations},regions:value.regions};
    if(!validPayload({schemaVersion:'1.0',siteGeneration:generation,network,regionalAvailability:regional},generation,network))return false;
    if(!value.stations.every(object))return false;
    const keys=new Set(value.stations.map(station=>station.stationKey));
    if(!(keys.size===value.stations.length && keys.size===value.mapping.observedStations && value.regions.every(region=>region.stationKeys.every(key=>keys.has(key))) && value.stations.every(station=>object(station) && station.stationKey===`${network}:${station.stationId}` && (station.address===null || typeof station.address==='string') && object(station.fuels) && FUELS.every(fuel=>object(station.fuels[fuel]) && STATUSES.includes(station.fuels[fuel].status) && typeof station.fuels[fuel].observed==='boolean' && (station.fuels[fuel].observed ? instant(station.fuels[fuel].observedAt)!==null : station.fuels[fuel].status==='unknown' && station.fuels[fuel].observedAt===null)))))return false;
    const byKey=new Map(value.stations.map(station=>[station.stationKey,station]));
    return value.regions.every(region=>region.stationKeys.every(key=>byKey.get(key).regionId===region.regionId) && FUELS.every(fuel=>{
      const rows=region.stationKeys.map(key=>byKey.get(key).fuels[fuel]), counts=region.fuels[fuel];
      return STATUSES.every(status=>rows.filter(row=>row.status===status).length===counts[status]) && rows.filter(row=>row.observed).length===counts.observed;
    }));
  }

  function validHistorySummary(value,generation,network) {
    if(!object(value) || value.schemaVersion!=='1.0' || value.siteGeneration!==generation || value.network!==network || value.cohortBasis!=='observed_stations_on_selected_day' || !Array.isArray(value.points))return false;
    let previous='';
    return value.points.every(point=>{
      if(!object(point) || typeof point.snapshotDate!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(point.snapshotDate) || point.snapshotDate<=previous || instant(point.snapshotDate+'T00:00:00Z')===null || !object(point.mapping) || !integer(point.mapping.observedStations) || !Array.isArray(point.regions))return false;
      previous=point.snapshotDate;
      const ids=new Set();let total=0;
      for(const region of point.regions){
        if(!object(region) || !Object.hasOwn(region,'regionId') || region.regionId!==null && (!integer(region.regionId) || region.regionId===0) || ids.has(region.regionId) || typeof region.regionName!=='string' || !integer(region.stations) || !object(region.fuels))return false;
        ids.add(region.regionId);total+=region.stations;
        for(const fuel of FUELS){const counts=region.fuels[fuel];if(!object(counts) || ![...STATUSES,'observed','known'].every(status=>integer(counts[status])) || STATUSES.reduce((sum,status)=>sum+counts[status],0)!==region.stations || counts.known!==counts.available+counts.not_available || counts.observed<counts.known+counts.maybe_available || counts.observed>region.stations)return false;}
      }
      return total===point.mapping.observedStations;
    });
  }

  function historicalSeries(points,keys,fuel) {
    return points.map(point=>{
      const regions=scopeRegions(point.regions,keys);
      const row={date:point.snapshotDate,stations:regions.reduce((sum,region)=>sum+region.stations,0),completeness:point.completeness};
      for(const status of STATUSES)row[status]=regions.reduce((sum,region)=>sum+region.fuels[fuel][status],0);
      // A missing region is not an observed zero in this partial source snapshot.
      if(!regions.length)for(const status of STATUSES)row[status]=null;
      return row;
    });
  }

  function historyMarkup(rows, availableWidth=780) {
    if(!rows.length)return '<p>Сохранённых наблюдений о наличии пока нет.</p>';
    const first=Date.parse(rows[0].date),last=Date.parse(rows.at(-1).date),maximum=Math.max(1,...rows.map(row=>row.stations));
    const width=Math.max(240,Math.min(780,Number(availableWidth)||780)), left=44, right=width-16;
    const x=day=>left+(right-left)*(Date.parse(day)-first)/(last-first || 86400000), y=value=>240-205*value/maximum;
    const colors={available:'#26863c',not_available:'#9f4f25',maybe_available:'#7b6400',unknown:'#596670'};
    const marks=STATUSES.map(status=>{
      let previous=null,paths='';
      for(const row of rows){if(row[status]===null){previous=null;continue;}if(previous && Date.parse(row.date)-Date.parse(previous.date)===86400000)paths+=`<line x1="${x(previous.date)}" y1="${y(previous[status])}" x2="${x(row.date)}" y2="${y(row[status])}" stroke="${colors[status]}" stroke-width="2"/>`;previous=row;}
      return paths+rows.filter(row=>row[status]!==null).map(row=>`<circle tabindex="0" role="button" aria-label="${calendarDay(row.date)} · ${STATUS_LABELS[status]}: ${row[status]} АЗС; наблюдалось ${row.stations}" data-ft-history-value="${escape(calendarDay(row.date))} · ${STATUS_LABELS[status]}: ${row[status]} АЗС; наблюдалось ${row.stations}" cx="${x(row.date)}" cy="${y(row[status])}" r="4" fill="${colors[status]}"/>`).join('');
    }).join('');
    return `<p class="ft-regional-note">Наблюдавшиеся АЗС. Состав выборки меняется между датами; это не доля всех заправок. Пропущенные дни и регионы не считаются нулём.</p><p>${STATUSES.map(status=>`<span style="color:${colors[status]}">${STATUS_LABELS[status]}</span>`).join(' · ')}</p><div class="ft-regional-scroll"><svg viewBox="0 0 ${width} 280" style="width:100%;max-width:780px;height:auto;font-size:12px" aria-label="Динамика числа АЗС по статусам наличия"><line x1="${left}" y1="240" x2="${right}" y2="240" stroke="#aeb8bd"/><text x="12" y="244">0</text><text x="8" y="34">${maximum}</text>${marks}<text x="${left}" y="275">${escape(calendarDay(rows[0].date,true))}</text><text x="${right}" y="275" text-anchor="end">${escape(calendarDay(rows.at(-1).date,true))}</text></svg></div><p data-ft-regional-readout role="status" class="ft-regional-note">Наведите на точку или выберите её клавишей Tab.</p><div class="ft-regional-scroll" tabindex="0" role="region" aria-label="История наличия по датам"><table class="ft-regional-table"><caption>История наблюдений наличия</caption><thead><tr><th scope="col">Дата</th><th scope="col">Наблюдавшиеся АЗС</th>${STATUSES.map(status=>`<th scope="col">${STATUS_LABELS[status]}</th>`).join('')}</tr></thead><tbody>${rows.slice().reverse().map(row=>`<tr><th scope="row">${escape(calendarDay(row.date))}</th><td>${row.stations || 'Нет наблюдений'}</td>${STATUSES.map(status=>`<td>${row[status]===null?'Нет наблюдений':row[status]}</td>`).join('')}</tr>`).join('')}</tbody></table></div><button type="button" class="ft-regional-action" data-ft-regional-history-csv>CSV — история выбранных регионов</button>`;
  }
  function orderedHeatmapRegions(regions, status, order = 'name') {
    return [...regions].sort((a,b) =>
      (FUELS.includes(order) ? b.fuels[order][status] - a.fuels[order][status] : 0)
      || a.regionName.localeCompare(b.regionName, 'ru'));
  }
  function heatmapMarkup(regions, status, order = 'name') {
    if (!STATUSES.includes(status)) throw new Error('unknown heatmap measure');
    const maximum = Math.max(0, ...regions.flatMap(region => FUELS.map(fuel => region.fuels[fuel][status])));
    const hues = {available:142, not_available:20, maybe_available:44, unknown:210};
    const rows = orderedHeatmapRegions(regions,status,order).map(region => `<tr data-region-key="${regionKey(region)}"><th scope="row">${escape(region.regionName)}</th>${FUELS.map(fuel => {
      const count = region.fuels[fuel][status];
      // Keep one linear positive-count scale, with a neutral zero background.
      const light = count && maximum ? 91 - 30 * count / maximum : 98;
      const saturation = count ? 45 : 0;
      return `<td style="background:hsl(${hues[status]} ${saturation}% ${light}%);color:#182a32" data-label="${LABELS[fuel]}" title="${escape(region.regionName)} · ${LABELS[fuel]} · ${STATUS_LABELS[status]}: ${count} АЗС из ${region.stations}">${count}</td>`;
    }).join('')}</tr>`).join('');
    return `<p class="ft-regional-note">Число АЗС со статусом «${STATUS_LABELS[status]}». Темнее — больше АЗС; общая шкала от 0 до ${maximum}. Ноль — ни одной АЗС с выбранным статусом, не отсутствие топлива. Это не доля заправок региона.</p><div class="ft-regional-scroll" tabindex="0" role="region" aria-label="Теплокарта наличия"><table class="ft-regional-table ft-heatmap"><caption class="visually-hidden">${STATUS_LABELS[status]} — число АЗС по регионам и топливу</caption><thead><tr><th scope="col">Регион</th>${FUELS.map(fuel=>`<th scope="col">${LABELS[fuel]}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  const historyIndex = generation => cachedJSON(indexCache,generation+'/history',`availability-history/generations/${generation}/index.json`,
      v=>object(v)&&v.schemaVersion==='1.0'&&[undefined,'gzip'].includes(v.dayCompression)&&v.cohortBasis==='observed_stations_on_selected_day'&&v.siteGeneration===generation&&Array.isArray(v.networks)&&object(v.dates)&&v.networks.every(n=>identifier(n)&&Array.isArray(v.dates[n])&&v.dates[n].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d))));
  function indexedDates(history,network) {
    return history.networks.includes(network)?[...history.dates[network]].sort().reverse():[];
  }
  async function historyDates(generation,network) {
    return indexedDates(await historyIndex(generation),network);
  }
  const currentIndex = generation => cachedJSON(indexCache,generation,`analytics/generations/${generation}/index.json`,v=>validIndex(v,generation));
  async function coverage(generation,network) {
    const [index,dates]=await Promise.all([currentIndex(generation),historyDates(generation,network)]);
    return {latest:index.regionalNetworks.includes(network),dates};
  }

  function mount(container, options) {
    mounts.get(container)?.destroy();
    const {generation, network} = options;
    const selectedFuel = FUELS.includes(options.fuel) ? options.fuel : 'ai_92';
    let destroyed = false, version = 0, disclosure = null, body = null;
    let selections = Array.isArray(options.regionKeys) ? [...new Set(options.regionKeys)] : (options.regionKey && options.regionKey !== 'all' ? [options.regionKey] : []);
    let selection = 'all', heatmapStatus = STATUSES.includes(options.heatmapStatus) ? options.heatmapStatus : 'available';
    let heatmapOrder = ['name',...FUELS].includes(options.heatmapOrder) ? options.heatmapOrder : 'name';
    let networkLoading = false, loaded = false, restoreStations = Boolean(options.showStations);
    let knownHistoryDates, historyCompression;
    const view = {destroy() {destroyed = true; version++; if (mounts.get(container) === view) mounts.delete(container);}};
    mounts.set(container, view);
    container.hidden = true;
    container.innerHTML = '';
    const current = token => !destroyed && container.isConnected && mounts.get(container) === view && token === version;
    if (!identifier(generation) || !identifier(network)) return view;

    async function offerArchive(host,token,stillOpen=()=>true) {
      if(!options.onDate || knownHistoryDates===null)return;
      try {
        const dates=knownHistoryDates ?? await historyDates(generation,network);
        if(!current(token) || !stillOpen())return;
        knownHistoryDates=dates;
        const other=dates.find(day=>day!==options.observationDate);
        if(other){
          host.innerHTML=`<p>Доступны наблюдения за другую дату.</p><button type="button" class="ft-regional-action" data-ft-regional-archive>Наблюдения за ${escape(calendarDay(other))}</button>`;
          host.querySelector('[data-ft-regional-archive]').onclick=()=>options.onDate(other);
        }
      } catch (_) { if(current(token))knownHistoryDates=null; /* Unknown is not empty. */ }
    }

    function render(payload) {
      const historical=payload.historicalPoint;
      const regional = historical ? {mapping:{...historical.mapping,catalogStations:historical.mapping.observedStations},regions:historical.regions} : payload.regionalAvailability, mapping = regional.mapping;
      const invalidSelection = selections.some(key => !regional.regions.some(region => regionKey(region) === key));
      if (invalidSelection) selections = [];
      selections = regional.regions.map(regionKey).filter(key=>selections.includes(key));
      selection = selections.length === 1 ? (selections[0]==='unknown'?'null':selections[0]) : 'all';
      const selected = regional.regions.find(region => String(region.regionId) === selection);
      const visible = scopeRegions(regional.regions, selections);
      const networkName = options.networkName || network;
      const summary = scopeSummary(visible, selectedFuel);
      const cohortLabel=historical?'АЗС с наблюдениями':'АЗС каталога';
      const scopeName = selected?.regionName || (selections.length ? `Выбрано регионов: ${selections.length}` : 'Все регионы');
      body.innerHTML = `<div class="ft-regional-controls"><details class="ft-region-picker" data-ft-regional-picker><summary>Регионы · ${escape(scopeName)}</summary><label class="ft-regional-label">Найти регион<input type="search" class="ft-region-search" data-ft-regional-search placeholder="Название региона"></label><fieldset class="ft-region-choices" data-ft-regional-select><legend class="visually-hidden">Регионы наличия, можно выбрать несколько</legend>${regional.regions.map(region => `<label class="ft-region-choice" data-region-name="${escape(region.regionName.toLocaleLowerCase('ru-RU'))}"><input type="checkbox" value="${regionKey(region)}"${selections.includes(regionKey(region))?' checked':''}>${escape(region.regionName)} · ${region.stations} АЗС</label>`).join('')}</fieldset><button type="button" class="ft-regional-action" data-ft-regional-all>Все регионы</button></details></div>
        ${!summary.oldest&&!summary.newest?'<p role="status">Для выбранного топлива и регионов нет датированных наблюдений. Это не означает отсутствия топлива.</p>':''}
        ${invalidSelection?'<p role="status">Выбранные регионы отсутствуют в этом наборе. Показаны все регионы.</p>':''}
        <p class="ft-regional-note">${escape(networkName)} · ${LABELS[selectedFuel]} · ${escape(scopeName)} · ${summary.stations.toLocaleString('ru-RU')} ${cohortLabel}.</p>
        ${historical?`<p class="ft-regional-note">Только наблюдения за ${escape(calendarDay(historical.snapshotDate))}. ${historical.completeness==='full'?'Сохранены все сведения этого сбора':historical.completeness==='partial'?'Получены сведения по части АЗС сети':'Полнота сведений не подтверждена'}; это не полный каталог. Регион вычислен по координатам того дня и используемым географическим границам.</p>`:''}
        <p class="ft-regional-note">Наблюдения наличия: ${summary.oldest || summary.newest ? `${dateLabel(summary.oldest)} — ${dateLabel(summary.newest)}` : 'даты отсутствуют'}.</p>
        <p class="ft-regional-note">Последние известные статусы могут быть устаревшими. Нет сведений — не отсутствие топлива.</p>
        <section class="quality-note" data-ft-regional-heatmap aria-label="Теплокарта по регионам и топливу"><h3 class="ft-regional-note">Теплокарта по регионам и топливу</h3><div class="ft-regional-controls"><label class="ft-regional-label">Статус<span class="ft-regional-select-shell"><select class="ft-regional-select" data-ft-regional-measure>${Object.entries(STATUS_LABELS).map(([key,label])=>`<option value="${key}"${key===heatmapStatus?' selected':''}>${label}</option>`).join('')}</select></span></label><label class="ft-regional-label">Порядок регионов в теплокарте<span class="ft-regional-select-shell"><select class="ft-regional-select" data-ft-regional-order><option value="name"${heatmapOrder==='name'?' selected':''}>По названию</option>${FUELS.map(fuel=>`<option value="${fuel}"${heatmapOrder===fuel?' selected':''}>Больше АЗС · ${LABELS[fuel]}</option>`).join('')}</select></span></label></div><p class="visually-hidden" data-ft-heatmap-order-status role="status"></p><div data-ft-regional-grid>${heatmapMarkup(visible,heatmapStatus,heatmapOrder)}</div></section>
        ${visible.length ? renderTable(visible, selectedFuel,Boolean(historical)) : '<p>В этой подготовленной выборке нет АЗС.</p>'}
        <div class="ft-regional-controls"><button type="button" class="ft-regional-action" data-ft-regional-fuel-csv>CSV — выбранное топливо</button>${selected && typeof options.onStations === 'function' ? `<button type="button" class="ft-regional-action" data-ft-regional-stations>Показать ${selected.stations} АЗС выбранного региона</button>` : ''}</div>
        <details class="quality-note"><summary>Все основные виды топлива</summary><button type="button" class="ft-regional-action" data-ft-regional-csv>CSV — все три вида топлива</button>${renderTable(visible,null,Boolean(historical))}</details>
        <details class="quality-note" data-ft-regional-history><summary>История наличия</summary><div data-ft-regional-history-body>Сохранённые наблюдения загрузятся при открытии.</div></details>
        <details class="quality-note"><summary>Как считаем наличие</summary>
        <p class="ft-regional-note">Регион определён по координатам АЗС и сохранённым границам, а не предоставлен топливным API. Возможны неточности границ; спорные случаи оставлены без региона.</p>
        <p class="ft-regional-note">${historical?'Наблюдавшиеся АЗС сети':'В каталоге сети'}: ${mapping.catalogStations} АЗС. Регион определён: ${mapping.assignedStations}; без определённого региона: ${mapping.unassignedStations}. ${historical?'Состав определяется только сохранёнными наблюдениями этого дня; текущий каталог не подставлен.':'В счётчиках сохранены АЗС без цены и без наблюдений о наличии.'}</p>
        <p class="ft-regional-note">«Есть», «Возможно, есть» и «Нет» — отдельные статусы по данным источника. Определённый статус включает только «Есть» и «Нет». «Нет сведений» не означает отсутствие топлива. Каталог не подтверждает, что каждая АЗС предлагает каждый вид топлива. Все счётчики наблюдений и определённых статусов сохранены в CSV.</p>
        <p class="ft-regional-note">Последние сохранённые наблюдения имеют собственные даты и могут быть устаревшими; это не единый свежий снимок. Московское время. Для нескольких продуктов одного топлива сохраняется самая ранняя дата АЗС; противоречивые статусы дают «Нет сведений».</p></details>`;
      body.querySelector('[data-ft-regional-select]').onchange = event => {
        if (destroyed || mounts.get(container) !== view) return;
        const key = event.target.value === 'null' ? 'unknown' : event.target.value;
        if (!regional.regions.some(region=>regionKey(region)===key)) return;
        selections = event.target.checked ? [...new Set([...selections,key])] : selections.filter(value=>value!==key);
        render(payload);
        body.querySelector('[data-ft-regional-picker]').open=true;
        body.querySelector(`input[value="${key}"]`)?.focus({preventScroll:true});
        options.onRegionsChange?.([...selections]);
        options.onRegionChange?.(selections.length===1?selections[0]:null);
      };
      body.querySelector('[data-ft-regional-all]').onclick=()=>{
        if (destroyed || mounts.get(container)!==view) return;
        selections=[];render(payload);body.querySelector('[data-ft-regional-picker]').querySelector('summary')?.focus({preventScroll:true});
        options.onRegionsChange?.([]);options.onRegionChange?.(null);
      };
      body.querySelector('[data-ft-regional-search]').oninput=event=>{
        const query=event.target.value.trim().toLocaleLowerCase('ru-RU');
        body.querySelectorAll('[data-region-name]').forEach(label=>{label.hidden=!label.dataset.regionName.includes(query);});
      };
      body.querySelector('[data-ft-regional-measure]').onchange=event=>{
        if (!STATUSES.includes(event.target.value) || destroyed || mounts.get(container)!==view) return;
        heatmapStatus=event.target.value;body.querySelector('[data-ft-regional-grid]').innerHTML=heatmapMarkup(visible,heatmapStatus,heatmapOrder);
        body.querySelector('[data-ft-heatmap-order-status]').textContent=heatmapOrder==='name'?'Регионы по названию':`Больше АЗС со статусом «${STATUS_LABELS[heatmapStatus]}» · ${LABELS[heatmapOrder]}`;
        options.onMeasureChange?.(heatmapStatus);
      };
      body.querySelector('[data-ft-regional-order]').onchange=event=>{
        if (!['name',...FUELS].includes(event.target.value) || destroyed || mounts.get(container)!==view) return;
        heatmapOrder=event.target.value;
        const table=body.querySelector('[data-ft-regional-grid]').querySelector('tbody');
        const nodes=new Map([...table.children].map(node=>[node.dataset.regionKey,node]));
        for(const region of orderedHeatmapRegions(visible,heatmapStatus,heatmapOrder)){
          const node=nodes.get(regionKey(region));if(!node)continue;
          if(typeof table.moveBefore==='function')table.moveBefore(node,null);else table.appendChild(node);
        }
        body.querySelector('[data-ft-heatmap-order-status]').textContent=heatmapOrder==='name'?'Регионы по названию':`Больше АЗС со статусом «${STATUS_LABELS[heatmapStatus]}» · ${LABELS[heatmapOrder]}`;
        options.onOrderChange?.(heatmapOrder);
      };
      const button = body.querySelector('[data-ft-regional-stations]');
      if (button) button.onclick = () => {
        if (!destroyed && mounts.get(container) === view && container.isConnected) options.onStations([...selected.stationKeys], {regionId: selected.regionId, regionName: selected.regionName, stations: selected.stations}, historical);
      };
      const history=body.querySelector('[data-ft-regional-history]');
      let historyLoaded=false;
      history.addEventListener('toggle',async()=>{
        if(!history.open || historyLoaded || destroyed)return;
        const host=body.querySelector('[data-ft-regional-history-body]');
        try {
          const response=await global.fetch(`availability-history/generations/${generation}/network/${network}.json`);
          if(!response.ok)throw new Error('history');
          const summary=await response.json();
          if(!validHistorySummary(summary,generation,network))throw new Error('history');
          if(destroyed || !host.isConnected || body.querySelector('[data-ft-regional-history-body]')!==host)return;
          const points=summary.points.filter(point=>!options.observationDate || point.snapshotDate<=options.observationDate);
          const rows=historicalSeries(points,selections,selectedFuel);host.innerHTML=historyMarkup(rows,host.clientWidth);historyLoaded=true;
          host.querySelectorAll('[data-ft-history-value]').forEach(mark=>{
            const show=()=>{host.querySelector('[data-ft-regional-readout]').textContent=mark.dataset.ftHistoryValue;};
            mark.onpointerenter=show;mark.onfocus=show;mark.onclick=show;
            mark.onkeydown=event=>{if(event.key==='Enter' || event.key===' '){event.preventDefault();show();}};
          });
          const csv=host.querySelector('[data-ft-regional-history-csv]');
          if(csv)csv.onclick=()=>downloadCsv([
            ['Дата','Наблюдавшиеся АЗС',...STATUSES.map(status=>STATUS_LABELS[status])],
            ...rows.slice().reverse().map(row=>[row.date,row.stations || null,...STATUSES.map(status=>row[status])]),
          ],`fueltrack-availability-history-${network}-${selectedFuel}.csv`);
        } catch(_) {if(!destroyed && body.querySelector('[data-ft-regional-history-body]')===host)host.textContent='Не удалось загрузить историю наличия. Цены и текущие сведения доступны отдельно.';}
      });
      const csvButton = body.querySelector('[data-ft-regional-csv]');
      if (csvButton) csvButton.onclick = () => {
        if (destroyed || mounts.get(container) !== view || !container.isConnected || !disclosure.open || body.querySelector('[data-ft-regional-csv]') !== csvButton) return;
        downloadMatrix(visible, networkName, `fueltrack-regional-fuels-${network}-${selections.length>1?'selection':selection === 'null' ? 'unknown' : selection}.csv`,null,Boolean(historical));
      };
      const fuelCsvButton = body.querySelector('[data-ft-regional-fuel-csv]');
      if (fuelCsvButton) fuelCsvButton.onclick = () => {
        if (destroyed || mounts.get(container) !== view || !container.isConnected || !disclosure.open || body.querySelector('[data-ft-regional-fuel-csv]') !== fuelCsvButton) return;
        downloadMatrix(visible, networkName, `fueltrack-regional-${network}-${selections.length>1?'selection':selection === 'null'?'unknown':selection}-${selectedFuel}.csv`, selectedFuel,Boolean(historical));
      };
    }

    async function loadNetwork() {
      if (!disclosure?.open || destroyed || networkLoading || loaded) return;
      networkLoading = true;
      const token = ++version;
      body.innerHTML = '<p role="status">Загружаем сохранённые данные о наличии…</p>';
      try {
        const key = `${generation}/${network}`;
        let payload;
        if(options.observationDate) {
          const day=options.observationDate;
          if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new Error('date');
          const point=await cachedJSON(networkCache,`${key}/${day}`,`availability-history/generations/${generation}/days/${network}/${day}.json${historyCompression ? '.gz' : ''}`,value=>validHistoryDay(value,generation,network,day),historyCompression);
          payload={historicalPoint:point};
        } else payload=await cachedJSON(networkCache, key, `analytics/generations/${generation}/network/${network}.json`, value => validPayload(value, generation, network));
        if (!current(token) || !disclosure.open) return;
        loaded = true;
        render(payload);
        if (restoreStations) {
          restoreStations = false;
          const restored = (payload.historicalPoint?.regions || payload.regionalAvailability.regions).find(region => String(region.regionId) === selection);
          if (restored && typeof options.onStations === 'function') options.onStations([...restored.stationKeys], {regionId: restored.regionId, regionName: restored.regionName, stations: restored.stations},payload.historicalPoint);
        }
      } catch (_) {
        if (!current(token) || !disclosure.open) return;
        body.innerHTML = `<p class="ft-regional-note">${options.observationDate?'За выбранный день сведения о наличии недоступны. Последние статусы не подставляются.':'Не удалось загрузить региональные данные.'} Цены и история доступны отдельно; ошибка не означает отсутствие топлива.</p><button type="button" class="ft-regional-action" data-ft-regional-retry>Попробовать снова</button><div data-ft-regional-alternatives></div>`;
        body.querySelector('[data-ft-regional-retry]').onclick = ()=>{
          if(knownHistoryDates===null)knownHistoryDates=undefined;
          return loadNetwork();
        };
        // A failed optional latest file is not proof that the archive vanished.
        // Offer another verified date only as an explicit action, never silently
        // replace the requested day or retry it against a different snapshot.
        networkLoading=false;
        await offerArchive(body.querySelector('[data-ft-regional-alternatives]'),token,()=>disclosure.open);
      } finally {
        if (token === version) networkLoading = false;
      }
    }

    async function loadIndex() {
      const token = ++version;
      knownHistoryDates=undefined;
      container.hidden = true;
      try {
        const day=options.observationDate;
        // A dated shard does not depend on the current coverage index and vice versa.
        const index=day ? null : await currentIndex(generation);
        if (!current(token)) return;
        let evidence=null;
        if(day){
          try { const history=await historyIndex(generation); historyCompression=history.dayCompression; evidence={dates:indexedDates(history,network)}; knownHistoryDates=evidence.dates; }
          catch (_) { knownHistoryDates=null; /* Try the exact shard, not latest. */ }
          if(evidence && !evidence.dates.length) evidence.latest=(await currentIndex(generation)).regionalNetworks.includes(network);
        } else if(options.onDate && !index.regionalNetworks.includes(network)){
          evidence={latest:false,dates:await historyDates(generation,network)};
        }
        if (!current(token)) return;
        if (evidence && (day ? !evidence.dates.includes(day) : !evidence.latest)) {
          container.hidden=false;
          const alternative=evidence.dates[0];
          const message=day && (evidence.latest || alternative) ? 'За выбранный день наблюдений наличия нет.' : alternative ? 'Текущих наблюдений нет. Доступна история.' : 'Региональные наблюдения наличия для этой сети не опубликованы.';
          container.innerHTML=`<p>${message} Это не означает отсутствия топлива.</p>`;
          if(options.onDate && (alternative || evidence.latest)){
            const action=document.createElement('button');action.type='button';action.className='availability-action';
            action.textContent=alternative?'Наблюдения за '+calendarDay(alternative):'Последние сведения';
            action.onclick=()=>options.onDate(alternative || '');container.append(action);
          }
          return;
        }
        if (!day && !index.regionalNetworks.includes(network)) {
          if (options.open) {
            container.hidden = false;
            container.innerHTML = '<p>Для этой сети региональные сведения о наличии топлива пока не опубликованы.</p>';
          }
          return;
        }
        container.innerHTML = `${style}<details class="ft-regional-section" data-ft-regional-open><summary>Наличие топлива по регионам</summary><div data-ft-regional-body></div></details>`;
        container.hidden = false;
        disclosure = container.querySelector('[data-ft-regional-open]');
        body = container.querySelector('[data-ft-regional-body]');
        disclosure.addEventListener('toggle', () => {
          if (disclosure.open) return loadNetwork();
          version++;
          networkLoading = false;
        });
        if (options.open) {disclosure.open = true; await loadNetwork();}
      } catch (_) {
        if (!current(token)) return;
        container.hidden = false;
        container.innerHTML = `${style}<p class="ft-regional-note">Дополнительные данные сейчас недоступны. Цены и история доступны отдельно.</p><button type="button" class="ft-regional-action" data-ft-regional-retry>Повторить проверку дополнительных данных</button><div data-ft-regional-alternatives></div>`;
        container.querySelector('[data-ft-regional-retry]').onclick = loadIndex;
        await offerArchive(container.querySelector('[data-ft-regional-alternatives]'),token);
      }
    }
    loadIndex();
    return view;
  }

  const api = {coverage, validIndex, validPayload, validHistoryDay, validHistorySummary, matrixRows, scopeSummary, scopeRegions, orderedHeatmapRegions, heatmapMarkup, historicalSeries, historyMarkup, mount};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FuelTrackRegionalAvailability = api;
})(typeof window === 'undefined' ? globalThis : window);
