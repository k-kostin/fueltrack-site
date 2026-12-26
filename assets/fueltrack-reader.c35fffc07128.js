// Pure display rules shared by overview, detail and regional samples.
const FuelTrackPresentation = (() => {
    const formatMoney = value => value == null ? 'Нет данных' : `${Number(value).toLocaleString('ru-RU', {minimumFractionDigits: 2, maximumFractionDigits: 2})} ₽`;
    const formatCount = value => Number(value).toLocaleString('ru-RU');
    const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[character]));
    const months = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
    const formatDate = value => {
      if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))return 'Нет наблюдений';
      const [year, month, day] = value.split('-').map(Number);
      return `${day} ${months[month - 1]} ${year}`;
    };
    const formatObserved = value => {
      if (!value) return 'Нет даты цены';
      const text = String(value);
      if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
        const parsed = new Date(text);
        if (Number.isNaN(parsed.getTime())) return 'Нет даты цены';
        const parts = new Intl.DateTimeFormat('ru-RU', {
          day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
          timeZone: 'Europe/Moscow',
        }).formatToParts(parsed);
        const part = type => parts.find(item => item.type === type).value;
        return `${part('day')} ${part('month')} ${part('year')}, ${part('hour')}:${part('minute')} мск`;
      }
      // Legacy timestamps without a timezone do not establish an absolute hour.
      if (!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(text)) return 'Нет даты цены';
      const [date] = text.split('T');
      const [year, month, day] = date.split('-').map(Number);
      if (!months[month - 1] || day < 1 || day > 31) return 'Нет даты цены';
      return `${day} ${months[month - 1]} ${year}`;
    };
    const formatAvailabilityObserved = value => {
      return formatObserved(value).replace('Нет даты цены', 'Нет даты наблюдения');
    };
    const PINNED_REGION_IDS = [77,50,78];
    const regionNameKey = name => name.toLocaleLowerCase('ru').replace(/^республика\s+/,'').replaceAll('ё','е');
    const regionAlpha = (a,b) => regionNameKey(a.name).localeCompare(regionNameKey(b.name),'ru');
    const regionEntryOrder = (a,b) => {
      const position = id => PINNED_REGION_IDS.includes(id)?PINNED_REGION_IDS.indexOf(id):PINNED_REGION_IDS.length;
      return position(a.id)-position(b.id) || regionAlpha(a,b);
    };
    function priceCoverage(priced, catalogue, historical=false) {
      if(historical)return 'Нет данных';
      if(!Number.isInteger(priced)||!Number.isInteger(catalogue)||catalogue<=0||priced<0||priced>catalogue)return 'Нет данных';
      return (100*priced/catalogue).toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
    }
    function compareNetworkPrice(a, b, order) {
      const name = a.name.localeCompare(b.name, 'ru');
      if (order === 'name') return name;
      const aValid = Number.isFinite(a.avg), bValid = Number.isFinite(b.avg);
      if (aValid !== bValid) return aValid ? -1 : 1;
      if (!aValid) return name;
      return (order === 'desc' ? b.avg - a.avg : a.avg - b.avg) || name;
    }
    function networkSampleNote(policy, source, count) {
      if (!policy) return '';
      if (policy.alternativeSources.includes(source)) return `${source} · ${policy.limitedCoverage}`;
      if (Number.isInteger(count) && count > 0 && count < policy.smallSampleBelow) {
        if (source === 'Официальный сайт Нефтьмагистрали') return 'Официальный сайт · не вся сеть';
        return [policy.smallSample, source, policy.limitedCoverage].filter(Boolean).join(' · ');
      }
      return '';
    }

    function networkDateNote(policy, day, newest, historical) {
      if (!policy || historical || !day || !newest) return '';
      const valid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000') &&
        Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
      if (!valid(day) || !valid(newest)) return '';
      const days = (Date.parse(newest + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 86400000;
      return days > policy.staleAfterDays ? `${policy.lagLabel} ${days} дн.` : '';
    }

    function priceSourceName(policy, network, source, historical) {
      return source || (!historical ? policy?.configuredLatest[network] : '') || '';
    }

    function stationAddress(station) {
      if (!station.address) return station.city || 'Адрес не указан';
      return station.city && !station.address.toLocaleLowerCase('ru').includes(station.city.toLocaleLowerCase('ru')) ? `${station.city}, ${station.address}` : station.address;
    }

    function publicStationName(station) {
      if (station.networkKey === 'lukoil' && (!station.name || station.name.startsWith('АЗС ·'))) return '';
      return station.name || '';
    }

    function stationHeading(station) {
      const name = publicStationName(station);
      return name ? `${station.network} · ${name}` : station.network;
    }

    function stationPrices(station) {
      return `<div class="station-prices"><div><span>АИ-92</span><strong>${formatMoney(station.prices.ai_92)}</strong></div><div><span>АИ-95</span><strong>${formatMoney(station.prices.ai_95)}</strong></div><div><span>ДТ</span><strong>${formatMoney(station.prices.diesel)}</strong></div></div>`;
    }

    function stationAdditionalPrices(station) {
      const products = station.additionalPrices || [];
      if (!products.length) return '';
      return `<details class="quality-note"><summary>Другие виды топлива</summary><table class="comparison-table" aria-label="Дополнительные цены источника"><thead><tr><th scope="col">Топливо</th><th scope="col">Цена, ₽/л</th><th scope="col">Данные получены</th></tr></thead><tbody>${products.map(product => `<tr><th scope="row">${escapeHtml(product.label || product.rawFuel)}</th><td data-label="Цена, ₽/л" class="price-cell">${formatMoney(product.price)}</td><td data-label="Данные получены"><time datetime="${escapeHtml(product.observedAt)}">${formatObserved(product.observedAt)}</time></td></tr>`).join('')}</tbody></table></details>`;
    }

    return {
      formatMoney, formatCount, escapeHtml, formatDate, formatObserved, formatAvailabilityObserved,
      regionAlpha, regionEntryOrder, priceCoverage, compareNetworkPrice,
      networkSampleNote, networkDateNote, priceSourceName,
      stationAddress, publicStationName, stationHeading, stationPrices, stationAdditionalPrices,
    };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FuelTrackPresentation;

// Render history from an explicit period and width. DOM and events stay in the reader.
const FuelTrackHistoryView = (() => {
    const {escapeHtml, formatMoney, formatCount, formatDate} =
      typeof module !== 'undefined' && module.exports
        ? require('./fueltrack-presentation.js') : FuelTrackPresentation;
    function pluralForm(value, one, few, many) {
      const lastTwo = value % 100;
      const last = value % 10;
      if (lastTwo >= 11 && lastTwo <= 14) return many;
      if (last === 1) return one;
      if (last >= 2 && last <= 4) return few;
      return many;
    }

    function selectHistoryPeriod(points, period) {
      if (!points?.length || period === 'all') return points || [];
      const end = Date.parse(`${points[points.length - 1][0]}T00:00:00Z`);
      const start = end - (Number(period) - 1) * 86400000;
      return points.filter(point => Date.parse(`${point[0]}T00:00:00Z`) >= start);
    }

    function historyMarkup(allPoints, options = {}, width = 920, historyPeriod = '90') {
      const {flagIndex = 2, countIndex = null, pointKind = 'dates', segmentIndex = null, breakIndex = null, productIndex = null, fuelLabel = ''} = options;
      const historyTitle = `История цен${fuelLabel ? ' · ' + fuelLabel : ''}`;
      const points = selectHistoryPeriod(allPoints, historyPeriod);
      if (!points.length) return `<h3>${escapeHtml(historyTitle)}</h3><p>Истории для выбранного топлива пока нет.</p>`;
      const periods = {30:'30 дней', 90:'90 дней', 365:'Год', all:'Всё время'};
      const gapCaption = points.some((point,index)=>index && (Date.parse(point[0])-Date.parse(points[index-1][0]))/86400000>3)
        ? '<p class="chart-caption">Перерыв в данных: даты без наблюдений не соединены линией.</p>' : '';
      const controls = `<div class="history-controls">${options.heading === false ? '' : `<h3>${escapeHtml(historyTitle)}</h3>`}<div class="period-switch" role="group" aria-label="Период">${Object.entries(periods).map(([value,label]) => `<button type="button" data-period="${value}" aria-pressed="${historyPeriod === value}">${label}</button>`).join('')}</div></div><p>Период отсчитывается от последней доступной цены.${options.heading === false ? ' ' + escapeHtml(historyTitle) + '.' : ''}</p>${gapCaption}`;
      const values = points.map(point => Number(point[1]));
      const min = Math.min(...values);
      const max = Math.max(...values);
      // A constant series still needs a non-degenerate axis; observations stay exact.
      const axisPadding = max === min ? .5 : 0;
      const axisMin = min - axisPadding;
      const axisMax = max + axisPadding;
      const axisSteps = axisMax - axisMin >= .03 ? [0,1/3,2/3,1] : [0,1];
      const height = 220;
      const left = 68;
      const right = 16;
      const top = 18;
      const bottom = 35;
      const timestamps = points.map(point => Date.parse(`${point[0]}T00:00:00Z`));
      const firstTime = Math.min(...timestamps);
      const lastTime = Math.max(...timestamps);
      const x = index => left + ((timestamps[index] - firstTime) / Math.max(lastTime - firstTime, 1)) * (width - left - right);
      const y = value => top + (1 - (value - axisMin) / Math.max(axisMax - axisMin, .01)) * (height - top - bottom);
      const segments = [];
      // Same price-history boundary as Streamlit (UX contract).
      const maxPriceGapDays = 3;
      let segment = [];
      points.forEach((point, index) => {
        const flagged = flagIndex != null && point[flagIndex] === false;
        const gapDays = index ? (timestamps[index] - timestamps[index - 1]) / 86400000 : 0;
        const segmentChanged = segmentIndex != null && index > 0 && point[segmentIndex] !== points[index - 1][segmentIndex];
        const explicitBreak = breakIndex != null && point[breakIndex] === true;
        if (flagged || gapDays > maxPriceGapDays || segmentChanged || explicitBreak) {
          if (segment.length) segments.push(segment);
          segment = [];
        }
        if (!flagged) segment.push(`${x(index).toFixed(1)},${y(Number(point[1])).toFixed(1)}`);
      });
      if (segment.length) segments.push(segment);
      const lines = segments.map(segmentPoints => `<polyline fill="none" stroke="oklch(58% 0.16 145)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${segmentPoints.join(' ')}"/>`).join('');
      const circles = points.map((point, index) => {
        const flagged = flagIndex != null && point[flagIndex] === false;
        const count = countIndex == null || point[countIndex] == null ? '' : ` · ${formatCount(point[countIndex])} АЗС`;
        const tooltip = `${formatDate(point[0])} · ${formatMoney(point[1])}${count}`;
        return `<circle class="chart-point" cx="${x(index).toFixed(1)}" cy="${y(Number(point[1])).toFixed(1)}" r="${flagged ? 4.5 : 3}" fill="${flagged ? 'oklch(62% 0.14 72)' : 'oklch(58% 0.16 145)'}" data-chart-tooltip="${tooltip}" aria-hidden="true" focusable="false"><title>${tooltip}</title></circle>`;
      }).join('');
      const latest = points[points.length - 1];
      const oldest = points[0];
      const change = Number(latest[1]) - Number(oldest[1]);
      const flaggedCount = flagIndex == null ? 0 : points.filter(point => point[flagIndex] === false).length;
      const segmentBreakCount = segmentIndex == null ? 0 : points.slice(1).filter((point, index) => point[segmentIndex] !== points[index][segmentIndex]).length;
      const dateRows = [...points].reverse().map(point => `<tr class="${flagIndex != null && point[flagIndex] === false ? 'flagged' : ''}"><td><time datetime="${escapeHtml(point[0])}">${formatDate(point[0])}</time></td><td>${escapeHtml(productIndex == null ? fuelLabel : (point[productIndex] || fuelLabel))}</td><td>${formatMoney(point[1])}</td>${countIndex == null ? '' : `<td>${point[countIndex] == null ? 'Нет данных' : formatCount(point[countIndex])}</td>`}${flagIndex == null ? '' : `<td>${point[flagIndex] === false ? 'Нет — отдельно от сравнения' : 'Да'}</td>`}</tr>`).join('');
      const pointLabel = pointKind === 'daily'
        ? `${formatCount(points.length)} ${pluralForm(points.length, 'дата', 'даты', 'дат')} наблюдений`
        : `${formatCount(points.length)} ${pluralForm(points.length, 'дата', 'даты', 'дат')} с опубликованной ценой`;
      const changeText = points.length < 2 ? 'Для сравнения нужны две даты.' : flaggedCount ? "Изменение не рассчитано: есть несопоставимые цены."
        : segmentBreakCount
        ? 'Общее изменение между первой и последней точкой не рассчитано: состав данных менялся.'
        : Math.abs(change) < .005
          ? 'Цена между первой и последней датой не изменилась.'
          : `Изменение за показанный период: ${change > 0 ? '+' : ''}${change.toLocaleString('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2})} ₽.`;
      const exportRows = [['Дата', 'Топливо', 'Цена, ₽/л', ...(countIndex == null ? [] : ['АЗС с ценой']), ...(flagIndex == null ? [] : ['Сопоставимая цена'])],
        ...points.map(point => [point[0], productIndex == null ? fuelLabel : (point[productIndex] || fuelLabel), point[1], ...(countIndex == null ? [] : [point[countIndex]]), ...(flagIndex == null ? [] : [point[flagIndex] === false ? 'Нет' : 'Да'])])];
      const tickDate = value => width < 480 && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('.') : formatDate(value);
      const tickPositions = [left, width - right];
      const midTicks = width < 600 || points.length < 3 ? '' : [1,2].map(part => {
        const target = firstTime + (lastTime - firstTime) * part / 3;
        const index = timestamps.reduce((best,time,i) => Math.abs(time-target) < Math.abs(timestamps[best]-target) ? i : best, 0);
        const position = x(index);
        if (tickPositions.some(tick => Math.abs(tick-position) < 150)) return '';
        tickPositions.push(position);
        return `<text x="${position}" y="${height-10}" text-anchor="middle" font-size="12" fill="oklch(50% 0.018 240)">${tickDate(points[index][0])}</text>`;
      }).join('');
      return `<div class="history-section" data-history-points="${escapeHtml(JSON.stringify(allPoints))}" data-history-options="${escapeHtml(JSON.stringify(options))}">${controls}<div class="chart-wrap"><div class="chart-help">Наведите, нажмите или используйте ← →</div><div class="chart-tooltip" role="status" aria-live="polite" hidden></div><svg class="history-chart" viewBox="0 0 ${width} ${height}" role="img" tabindex="0" aria-label="${escapeHtml(historyTitle)} с ${formatDate(oldest[0])} по ${formatDate(latest[0])}. Стрелки влево и вправо переключают даты.">
        <line x1="${left}" y1="${top}" x2="${left}" y2="${height - bottom}" stroke="oklch(88% 0.008 240)"/>
        <line x1="${left}" y1="${height - bottom}" x2="${width - right}" y2="${height - bottom}" stroke="oklch(88% 0.008 240)"/>
        ${axisSteps.map(step=>{const value=axisMin+(axisMax-axisMin)*step;const pos=y(value);return `${step>0&&step<1?`<line x1="${left}" y1="${pos}" x2="${width-right}" y2="${pos}" stroke="oklch(93% 0.008 240)"/>`:''}<text x="${left-7}" y="${pos+4}" text-anchor="end" fill="oklch(50% 0.018 240)" font-size="12">${formatMoney(value)}</text>`;}).join('')}
        ${lines}
        ${circles}
        <text x="${left}" y="${height - 10}" fill="oklch(50% 0.018 240)" font-size="12">${tickDate(oldest[0])}</text>
        ${midTicks}
        ${points.length > 1 ? `<text x="${width - right}" y="${height - 10}" text-anchor="end" fill="oklch(50% 0.018 240)" font-size="12">${tickDate(latest[0])}</text>` : ''}
      </svg></div><p class="chart-caption">${pointLabel}. ${changeText} ${pointKind === 'daily' ? 'Показаны все опубликованные даты; даты без наблюдений пропущены.' : 'Даты без наблюдений пропущены.'}${flaggedCount ? ` ${formatCount(flaggedCount)} ${pluralForm(flaggedCount, 'резкое изменение показано', 'резких изменения показаны', 'резких изменений показаны')} жёлтым и не соединены с основной линией.` : ''}${segmentBreakCount ? ' Участки с разным составом данных не соединены.' : ''}</p><details class="history-dates"><summary>Все даты и цены · ${formatCount(points.length)}</summary><div class="table-wrap"><table><caption class="visually-hidden">${escapeHtml(fuelLabel)} — цены за выбранный период</caption><thead><tr><th scope="col">Дата</th><th scope="col">Топливо</th><th scope="col">Цена, ₽/л</th>${countIndex == null ? '' : '<th scope="col">АЗС с ценой</th>'}${flagIndex == null ? '' : '<th scope="col">Сопоставимая цена</th>'}</tr></thead><tbody>${dateRows}</tbody></table></div></details><button class="availability-action" type="button" data-history-csv="${escapeHtml(JSON.stringify(exportRows))}">Скачать историю CSV</button></div>`;
    }

    return {pluralForm, selectHistoryPeriod, historyMarkup};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FuelTrackHistoryView;

// Route parsing is independent of DOM and history. Resolve membership only
// after the requested observation has loaded.
const FuelTrackRoutes = (() => {
  function codec(routeDefaults) {
    function routeUrl(href, route) {
      const url = new URL(href);
      url.searchParams.delete('reader');
      for (const [field, initial] of Object.entries(routeDefaults)) {
        const key = 'ft.' + field, value = route[field];
        url.searchParams.delete(key);
        if (Array.isArray(initial)) {
          for (const item of value) url.searchParams.append(key, item);
        } else if (value !== initial && value != null) {
          url.searchParams.set(key, String(value));
        }
      }
      return url;
    }

    function readRoute(href) {
      const params = new URL(href).searchParams;
      const route = {...routeDefaults};
      let compact = false;
      for (const [field, initial] of Object.entries(routeDefaults)) {
        const key = 'ft.' + field;
        if (!params.has(key)) continue;
        compact = true;
        route[field] = Array.isArray(initial) ? params.getAll(key) : params.get(key);
      }
      if (compact) return route;
      try { return JSON.parse(params.get('reader') || '{}'); }
      catch (_) { return {}; }
    }
    return {routeUrl, readRoute};
  }

  function sanitize(route) {
    // Valid JSON is not necessarily a route: null, arrays and scalars fail closed.
    if (!route || typeof route !== 'object' || Array.isArray(route)) route = {};
    route = Object.fromEntries(Object.entries(route).filter(([key, value]) => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) || (key==='analyticsRegions' && Array.isArray(value))));
    return route;
  }

  function resolve(route, {data, labels, availabilityLabels, observationDate, hasMatrix}) {
    const networkFuel = Object.hasOwn(labels, route.fuel) ? route.fuel : 'ai_92';
    const regionPremium = route.regionPremium === 'yes';
    const networkPremium = route.networkPremium === 'yes';
    const regionFuel = Object.hasOwn(labels, route.regionFuel) ? route.regionFuel : networkFuel;
    const stationFuel = Object.hasOwn(labels, route.stationFuel) ? route.stationFuel : networkFuel;
    const stationStatusFuel = Object.hasOwn(labels, route.stationStatusFuel) ? route.stationStatusFuel : 'ai_92';
    const stationStatus = Object.hasOwn(availabilityLabels, route.status) ? route.status : '';
    const historyPeriod = ['30','90','365','all'].includes(route.period) ? route.period : '90';
    let analyticsDate = /^\d{4}-\d{2}-\d{2}$/.test(route.analyticsDate || '') ? route.analyticsDate : '';
    if(observationDate && (!analyticsDate || analyticsDate>observationDate))analyticsDate=observationDate;
    const analyticsOpen = route.analyticsOpen === 'yes';
    const networkMode = ['history','distribution','availability'].includes(route.networkMode) ? route.networkMode : (route.analyticsRegionStations==='yes' ? 'availability' : route.analyticsOpen==='yes' ? 'distribution' : 'history');
    const analyticsRegion = /^(unknown|\d+)$/.test(route.analyticsRegion||'') ? route.analyticsRegion : '';
    const analyticsRegions = Array.isArray(route.analyticsRegions) ? [...new Set(route.analyticsRegions.filter(key=>typeof key==='string' && /^(unknown|[1-9]\d{0,11})$/.test(key)))].slice(0,100) : [];
    const analyticsStatus = ['available','maybe_available','not_available','unknown'].includes(route.analyticsStatus) ? route.analyticsStatus : 'available';
    const analyticsHeatmapOrder = ['name','ai_92','ai_95','diesel'].includes(route.analyticsHeatmapOrder) ? route.analyticsHeatmapOrder : 'name';
    const analyticsRegionStations = route.analyticsRegionStations === 'yes';
    const analyticsReturnNetwork = data.networks.some(n=>n.key===route.analyticsReturnNetwork) && data.stations.some(s=>s.key===route.stationKey && s.networkKey===route.analyticsReturnNetwork) ? route.analyticsReturnNetwork : '';
    const analyticsReturnFuel = Object.hasOwn(labels,route.analyticsReturnFuel) ? route.analyticsReturnFuel : '';
    const regionSort = ['major','name','asc','desc'].includes(route.regionSort) ? route.regionSort : 'major';
    const regionMode = hasMatrix && route.regionMode === 'compare' ? 'compare' : 'summary';
    const matrixFuel = Object.hasOwn(labels, route.matrixFuel) ? route.matrixFuel : 'ai_92';
    const matrixMeasure = route.matrixMeasure === 'median' ? 'median' : 'mean';
    const matrixNetwork = data.networks.some(n=>n.key===route.matrixNetwork) ? route.matrixNetwork : '';
    const matrixQuery = String(route.matrixQuery || '').slice(0,300);
    const matrixSample = /^[a-z][a-z0-9_]*:(?:unknown|[1-9][0-9]{0,11})$/.test(route.matrixSample || '') && route.matrixSample!=='all:unknown' ? route.matrixSample : '';
    const matrixOrder = route.matrixOrder==='desc'?'desc':'asc';
    const matrixReturn = route.matrixReturn === 'yes' && matrixSample ? 'yes' : '';
    const networkSort = ['name','asc','desc'].includes(route.networkSort) ? route.networkSort : 'name';
    const regionQuery = String(route.regionQuery || '').slice(0,300);
    const stationQuery = String(route.q || '').slice(0,300);
    const activeNetwork = data.networks.some(n => n.key === route.network) ? route.network : '';
    const stationLimit = Math.max(50, Math.min(Number(route.limit) || 50, data.stations.length));
    const selectedNetworkKey = data.networks.some(n => n.key === route.networkKey) ? route.networkKey : '';
    const selectedRegionId = Object.values(data.regions).flat().some(r => r.id === Number(route.regionId)) ? Number(route.regionId) : null;
    const selectedStationKey = data.stations.some(s => s.key === route.stationKey) ? route.stationKey : '';
    const view = ['overview','networks','regions','stations','data'].includes(route.view) ? route.view : 'overview';
    const targetExists = view === 'networks' ? Boolean(selectedNetworkKey)
      : view === 'regions' ? selectedRegionId !== null
      : view === 'stations' && data.stations.some(s => s.key === route.stationKey);
    const openDetail = route.detail === view && targetExists && !(view === 'regions' && regionMode === 'compare');
    const returnView = openDetail && ['networks','regions'].includes(view) && ['overview',view].includes(route.returnView) ? route.returnView : '';
    const returnFuel = returnView && Object.hasOwn(labels, route.returnFuel) ? route.returnFuel : '';
    const returnPremium = returnFuel && route.returnPremium === 'yes' ? 'yes' : '';
    return {
      networkFuel, regionPremium, networkPremium, regionFuel, stationFuel,
      stationStatusFuel, stationStatus, historyPeriod, analyticsDate, analyticsOpen,
      networkMode, analyticsRegion, analyticsRegions, analyticsStatus, analyticsHeatmapOrder,
      analyticsRegionStations, analyticsReturnNetwork, analyticsReturnFuel, regionSort, regionMode,
      matrixFuel, matrixMeasure, matrixNetwork, matrixQuery, matrixSample,
      matrixOrder, matrixReturn, networkSort, regionQuery, stationQuery,
      activeNetwork, stationLimit, selectedNetworkKey, selectedRegionId, selectedStationKey,
      view, openDetail, returnView, returnFuel,
      returnPremium,
    };
  }

  return {codec, sanitize, resolve};
})();

    const {
      formatMoney, formatCount, escapeHtml, formatDate, formatObserved, formatAvailabilityObserved,
      regionAlpha, regionEntryOrder, priceCoverage, compareNetworkPrice,
      networkSampleNote, networkDateNote, priceSourceName,
      stationAddress, publicStationName, stationHeading, stationPrices, stationAdditionalPrices,
    } = FuelTrackPresentation;
    const {pluralForm} = FuelTrackHistoryView;
    const data = window.FUELTRACK_DATA;
    const {downloadCsv} = window.FuelTrackCsv;
    if (data.meta.previewNotice) {
      const note = document.getElementById('candidate-preview-note');
      note.textContent = data.meta.previewNotice;
      note.hidden = false;
    }
    const latestData = structuredClone(data);
    const observationClient = window.FuelTrackObservations?.createClient(data.meta.siteGeneration);
    let observationDate = '', observationRequest = 0;
    let observationController;
    let historyIndexPromise = null;
    const historicalDayCache = new Map();
    function loadHistoricalIndex() {
      const generation=data.meta.siteGeneration;
      if(!historyIndexPromise)historyIndexPromise=fetch(`availability-history/generations/${generation}/index.json`).then(response=>{if(!response.ok)throw new Error('history');return response.json();}).then(index=>{if(index.siteGeneration!==generation || index.schemaVersion!=='1.0' || index.cohortBasis!=='observed_stations_on_selected_day' || !Array.isArray(index.networks) || !index.networks.every(key=>/^[a-zA-Z0-9_-]+$/.test(key)) || !index.dates)throw new Error('history');return index;}).catch(error=>{historyIndexPromise=null;throw error;});
      return historyIndexPromise;
    }

    async function loadHistoricalDay(network,date) {
      const generation=data.meta.siteGeneration;
      const index=await loadHistoricalIndex();
      if(!index.networks.includes(network) || !index.dates[network]?.includes(date))return null;
      const key=`${network}/${date}`;
      if(![undefined,'gzip'].includes(index.dayCompression))throw new Error('history');
      if(!historicalDayCache.has(key))historicalDayCache.set(key,fetch(`availability-history/generations/${generation}/days/${network}/${date}.json${index.dayCompression ? '.gz' : ''}`).then(response=>window.FuelTrackJSON.readResponse(response,index.dayCompression)).then(point=>{if(!window.FuelTrackRegionalAvailability.validHistoryDay(point,generation,network,date))throw new Error('history');return point;}).catch(error=>{historicalDayCache.delete(key);throw error;}));
      return historicalDayCache.get(key);
    }
    const priceHistoryClient = window.FuelTrackPriceHistory
      ? new window.FuelTrackPriceHistory.FuelTrackPriceHistoryClient({
          siteGeneration: data.meta.siteGeneration || '',
        })
      : null;
    const baseAvailabilityClient = window.FuelTrackAvailability
      ? new window.FuelTrackAvailability.FuelTrackAvailabilityClient({
          siteGeneration: data.meta.siteGeneration || '',
        })
      : null;
    const availabilityClient = baseAvailabilityClient;
    const labels = {ai_92:'АИ-92', ai_95:'АИ-95', diesel:'ДТ'};
    let networkFuel = 'ai_92';
    let regionFuel = 'ai_92';
    let regionPremium = false;
    let networkPremium = false;
    let networkSort = 'name';
    const networkPriceKey = () => networkFuel + (networkPremium ? '_premium' : '');
    const networkPriceLabel = () => labels[networkFuel] + (networkPremium ? ' · премиум' : '');
    const regionalKey = () => regionFuel + (regionPremium ? '_premium' : '');
    const regionalLabel = () => labels[regionFuel] + (regionPremium ? '+' : '');
    let regionSort = 'major';
    let regionQuery = '';
    let regionMode = 'summary', matrixFuel = 'ai_92', matrixMeasure = 'mean', matrixNetwork = '', matrixQuery = '';
    let matrixMountKey = '';
    let matrixSample = '', matrixReturn = '', matrixOrder = 'asc';
    let selectedNetworkKey = '';
    let selectedRegionId = null;
    let stationQuery = '';
    let activeNetwork = '';
    let stationLimit = 50;
    let stationAvailabilityToken = 0;
    let stationAvailabilityController = null;
    let activeView = 'overview';
    let detailView = '';
    let selectedStationKey = '';
    let stationFuel = 'ai_92';
    let stationStatusFuel = 'ai_92';
    let stationStatus = '';
    let stationStatusList = null;
    let stationStatusState = 'idle';
    let historyPeriod = '90';
    let analyticsDate = '';
    let analyticsOpen = false;
    let networkMode = 'history';
    let analyticsRegion = '';
    let analyticsRegions = [];
    let analyticsStatus = 'available';
    let analyticsHeatmapOrder = 'name';
    let analyticsRegionStations = false;
    let analyticsReturnNetwork = '';
    let analyticsReturnFuel = '';
    let restoringRoute = false;
    let returnView = '', returnFuel = '', returnPremium = '';
    const listPositions = {};
    let requestedObservationDate = null;

    function routeSnapshot() {
      return {view: activeView, detail: detailView, returnView, returnFuel, returnPremium, fuel: networkFuel, regionFuel, regionPremium:regionPremium?'yes':'', networkPremium:networkPremium?'yes':'',
        regionSort, regionQuery, networkSort, regionMode, matrixFuel, matrixMeasure, matrixNetwork, matrixQuery, matrixSample, matrixReturn, matrixOrder, network: activeNetwork, q: stationQuery,
        limit: stationLimit, networkKey: selectedNetworkKey, regionId: selectedRegionId,
        stationKey: selectedStationKey, stationFuel, stationStatusFuel, status: stationStatus, period: historyPeriod,
        observationDate: requestedObservationDate ?? observationDate, analyticsDate, analyticsOpen: analyticsOpen ? 'yes' : '', networkMode, analyticsRegion, analyticsRegions, analyticsStatus, analyticsHeatmapOrder,
        analyticsRegionStations:analyticsRegionStations?'yes':'', analyticsReturnNetwork, analyticsReturnFuel};
    }

    // A fresh reader defines the defaults; serialize only differences. Explicit
    // defaults on read keep independent fuel choices independent, unlike sparse
    // legacy JSON, where an omitted regional/station fuel inherited network fuel.
    const {routeUrl, readRoute} = FuelTrackRoutes.codec(routeSnapshot());

    async function setObservationDate(date, {render=true, onRetry, onChange}={}) {
      const token=++observationRequest, select=document.getElementById('observation-date'), error=document.getElementById('observation-error');
      const errorText=document.getElementById('observation-error-text'), retry=document.getElementById('observation-retry');
      observationController?.abort();
      const controller=new AbortController();
      observationController=controller;
      const progress=document.getElementById('observation-progress');
      const bar=document.getElementById('observation-bar'), latest=document.getElementById('observation-latest'), summary=document.getElementById('observation-summary');
      const note=document.getElementById('observation-note');
      const nav=document.querySelector('.nav');
      const previous={...data}, previousDate=observationDate, previousAnalyticsDate=analyticsDate;
      const restoreFocus = document.activeElement === select;
      const fromRetry = document.activeElement === retry;
      const target = date ? `наблюдения за ${formatDate(date)}` : 'последние сведения';
      select.disabled=true;error.hidden=true;retry.onclick=null;
      note.textContent='';
      requestedObservationDate=date;
      bar.parentElement.classList.add('observation-unavailable');
      nav.inert=true;
      if(date) {
        bar.hidden=false;
        latest.hidden=false;
        latest.onclick=()=> (onChange ?? setObservationDate)('');
        summary.textContent=`Запрошено: ${formatDate(date)} · Изменить`;
      }
      progress.textContent=`Загружаем ${target}…`;
      try {
        let selected;
        if(date) {
          const index=await loadObservationDates();
          if(token!==observationRequest)return false;
          if(!index.dates.includes(date))throw new Error('Observation date not indexed');
          const snapshot=await observationClient.loadDate(date,controller.signal);
          selected=window.FuelTrackObservations.applySnapshot(latestData,snapshot);
        } else {
          selected=structuredClone(latestData);
        }
        if(token!==observationRequest)return false;
        observationDate=date;
        Object.assign(data,selected);
        analyticsDate=date;
        stationStatusState='idle';stationStatusList=null;
        stationAvailabilityController?.abort();stationAvailabilityToken++;
        note.textContent=date ? `Наблюдения за ${formatDate(date)}. Пропуски не заполняются данными других дней. Список АЗС и их названия — из текущего каталога.` : 'У цен и наличия — собственные даты наблюдений.';
        summary.textContent=date ? `Дата наблюдений: ${formatDate(date)} · Изменить` : 'Последние сведения · Выбрать дату';
        if(!date && document.activeElement===latest)summary.focus({preventScroll:true});
        latest.hidden=!date;
        latest.onclick=()=>setObservationDate('');
        select.value=date;
        select.onchange=event=>setObservationDate(event.target.value);
        document.getElementById('stations-date').textContent=date?`Цены за ${formatDate(date)} · состав текущего каталога`:`Данные обновлены по ${formatDate(data.meta.networkDate)}`;
        if(render){renderFreshnessCopy();renderDataCoverageCopy();renderNetworks();renderRegions();renderStations();if(detailView===activeView){if(activeView==='networks')renderNetworkDetail();else if(activeView==='regions')renderRegionDetail();else if(activeView==='stations')openStation(selectedStationKey,stationFuel);}writeRoute(true);}
        requestedObservationDate=null;
        return true;
      } catch(_) {
        if(token!==observationRequest)return false;
        Object.assign(data,previous);observationDate=previousDate;analyticsDate=previousAnalyticsDate;
        error.hidden=false;
        errorText.textContent=`Не удалось прочитать ${target}. Цены с других дат не подставлены.`;
        retry.onclick=onRetry ?? (()=>setObservationDate(date,{render}));
        select.value=date;
        select.onchange=event=>(onChange ?? setObservationDate)(event.target.value);
        if(render)writeRoute(true);
        return false;
      } finally {
        if(token===observationRequest){
          observationController=null;
          progress.textContent='';
          if(!error.hidden) {
            note.textContent='Выберите другую дату или вернитесь к последним сведениям.';
          } else {
            bar.parentElement.classList.remove('observation-unavailable');
            nav.inert=false;
          }
          select.disabled=false;
          if(document.activeElement===document.body || document.activeElement===retry) {
            if(fromRetry)(error.hidden?summary:retry).focus({preventScroll:true});
            else if(restoreFocus && document.activeElement===document.body)select.focus({preventScroll:true});
          }
        }
      }
    }

    async function loadObservationDates() {
      const index=await observationClient.loadIndex();
      const selector=document.getElementById('observation-date');
      selector.replaceChildren(new Option('Последние сведения',''), ...[...index.dates].reverse().map(date=>new Option(formatDate(date),date)));
      selector.value=requestedObservationDate ?? observationDate;
      document.getElementById('observation-bar').hidden=false;
      return index;
    }

    async function initObservationDates() {
      if(!observationClient)return;
      try { await loadObservationDates(); }
      catch(_) { /* Legacy generation has no exact-day package. Current readers remain usable. */ }
    }

    function savePosition() {
      if (restoringRoute) return;
      const el = document.activeElement;
      const focus = el?.dataset?.stationKey ? `[data-station-key="${CSS.escape(el.dataset.stationKey)}"]`
        : el?.dataset?.networkKey ? `[data-network-key="${CSS.escape(el.dataset.networkKey)}"]`
        : el?.dataset?.regionId ? `[data-region-id="${CSS.escape(el.dataset.regionId)}"]`
        : el?.dataset?.overviewRegion ? `[data-overview-region="${CSS.escape(el.dataset.overviewRegion)}"]`
        : el?.id === 'overview-availability' ? '#overview-availability' : '';
      if (!detailView) listPositions[activeView] = {y: window.scrollY, focus};
      window.history.replaceState({route: routeSnapshot(), y: window.scrollY, focus, listPositions: {...listPositions}}, '', window.location.href);
    }

    function writeRoute(replace = false) {
      if (restoringRoute) return;
      const route = routeSnapshot();
      window.history[replace ? 'replaceState' : 'pushState']({route, y: window.scrollY, listPositions: {...listPositions}}, '', routeUrl(window.location.href, route));
    }

    function visibleControl(selector) {
      return [...document.querySelectorAll(selector)].find(el => el.getClientRects().length);
    }

    function returnToList() {
      if(activeView==='stations' && matrixReturn==='yes'){
        matrixReturn='';matrixMountKey='';showView('regions');renderRegionMode();return;
      }
      if(activeView==='stations' && analyticsReturnNetwork){
        const key=selectedStationKey;
        selectedNetworkKey=analyticsReturnNetwork;
        networkFuel=analyticsReturnFuel || networkFuel;
        analyticsReturnNetwork=''; analyticsReturnFuel='';
        renderNetworks(); showView('networks',true);
        // The optional panel restores its exact-key list after its lazy load.
        document.getElementById('network-detail').dataset.returnStation=key;
        return;
      }
      const target = returnView || activeView;
      savePosition();
      if (returnFuel && activeView === 'networks') {
        networkFuel = returnFuel; networkPremium = returnPremium === 'yes';
        renderNetworks();
      } else if (returnFuel && activeView === 'regions') {
        regionFuel = returnFuel; regionPremium = returnPremium === 'yes';
        renderRegions();
      }
      showView(target);
      const position = listPositions[target];
      requestAnimationFrame(() => {
        const control = position?.focus && visibleControl(`#${target} ${position.focus}`);
        control?.focus({preventScroll:true});
        window.scrollTo(0, position?.y || 0);
      });
    }

    function rememberListOrigin(view, fuel, premium) {
      if (restoringRoute || detailView) return;
      returnView = view; returnFuel = fuel; returnPremium = premium ? 'yes' : '';
    }

    function detailHeaderMarkup() {
      const label = matrixReturn==='yes' ? '← К АЗС сравнения' : analyticsReturnNetwork ? '← К региональному срезу' : returnView === 'overview' ? '← К обзору' : '← К списку';
      return `<button class="button-link detail-back" type="button" data-return-list>${label}</button>`;
    }

    function wireDetail(container) {
      wirePremiumControls(container);
      container.querySelector('[data-return-list]')?.addEventListener('click', returnToList);
      container.querySelectorAll('[data-history-scope]').forEach(button => {
        if (button.dataset.historyScope === 'station') return;
        button.addEventListener('click', () => {
          savePosition();
          if (button.dataset.historyScope === 'network') networkFuel = button.dataset.historyFuel;
          else regionFuel = button.dataset.historyFuel;
          renderNetworks(); renderRegions(); writeRoute();
          container.querySelector(`[data-history-fuel="${button.dataset.historyFuel}"]`)?.focus({preventScroll:true});
        });
      });
    }

    const priceMarkup = value => `<span class="price-cell">${formatMoney(value)}</span>`;
    const perLitre = value => Number.isFinite(value) ? formatMoney(value)+'/л' : 'Нет данных';
    function displayedRange(low,high) {
      if(!Number.isFinite(low)||!Number.isFinite(high))return 'Нет данных';
      if(low===high)return perLitre(low); // Prepared precision; no claim about every pump price.
      const label = formatMoney(low)===formatMoney(high) ? n=>String(n).replace('.',',') : n=>formatMoney(n).replace(/\s*₽$/,'');
      return label(low)+' — '+label(high)+' ₽/л';
    }
    const missingNetworkPriceText = () => observationDate ? 'Нет цены за эту дату' : 'Нет сведений о цене';
    const rangeText = info => info ? displayedRange(info.min,info.max) : missingNetworkPriceText();
    function cohortText(info,network){
      if(!info || !Number.isInteger(info.stations))return 'Размер выборки неизвестен';
      const share=priceCoverage(info.stations,network.stationCount,Boolean(observationDate));
      return share==='Нет данных' ? `С ценой: ${formatCount(info.stations)} АЗС · размер списка на дату не подтверждён` : `${formatCount(info.stations)} из ${formatCount(network.stationCount)} АЗС нашего списка · ${share}`;
    }

    function regionalCoverageText(rankingCount) {
      const selectedDay = data.meta.observationDate;
      const day = selectedDay || data.meta.regionalDate;
      const scope = day ? ` на ${formatDate(day)}` : '';
      const ranking = `${regionalLabel()} · Регионов с сопоставимыми ценами${scope}: ${formatCount(rankingCount)}.`;
      const explanation = 'В рейтинг входят только сопоставимые цены выбранного топлива. Исключённые цены сохранены в истории.';
      if (selectedDay) return `${ranking} ${explanation} Общий охват за выбранный день не указан.`;
      const {publishedRegions: published, totalRegions: total} = data.meta;
      const latest = Number.isInteger(published) && Number.isInteger(total) && published >= 0 && published <= total && total > 0
        ? `В последнем обновлении опубликованы цены хотя бы на один вид топлива для ${formatCount(published)} из ${formatCount(total)} регионов.`
        : 'Общий охват последнего обновления не указан.';
      return `${ranking} ${explanation} ${latest}`;
    }

    function renderFreshnessCopy() {
      const regionalDate = formatDate(data.meta.regionalDate);
      document.getElementById('data-freshness-copy').innerHTML = `<p>Сети обновляются независимо. Дата сбора не обязательно совпадает с датой изменения цены на заправке.</p><table class="comparison-table"><caption class="visually-hidden">Даты сбора опубликованных цен по сетям</caption><thead><tr><th scope="col">Сеть</th><th scope="col">Дата сбора цен</th></tr></thead><tbody>${data.networks.map(network => `<tr><td data-label="Сеть">${escapeHtml(network.name)}</td><td data-label="Дата сбора цен">${formatDate(network.latestDate)}</td></tr>`).join('')}</tbody></table><p>Региональные цены — по ${regionalDate}. У цен отдельных АЗС и сведений о наличии указаны собственные даты.</p>`;
    }

    function historyMarkup(points, options, chartWidth) {
      const width = chartWidth || Math.max(260, Math.min(920, document.documentElement.clientWidth - 100));
      return FuelTrackHistoryView.historyMarkup(points, options, width, historyPeriod);
    }

    function wireChartTooltips(container) {
      container.querySelectorAll('[data-period]').forEach(button => button.addEventListener('click', () => {
        savePosition();
        historyPeriod = button.dataset.period;
        const section = button.closest('.history-section');
        const points = JSON.parse(section.dataset.historyPoints);
        const options = JSON.parse(section.dataset.historyOptions);
        const wasOpen = section.querySelector('details').open;
        const host = document.createElement('div');
        host.innerHTML = historyMarkup(points, options);
        const next = host.firstElementChild;
        section.replaceWith(next);
        next.querySelector('details').open = wasOpen;
        wireChartTooltips(next);
        next.querySelector(`[data-period="${historyPeriod}"]`).focus({preventScroll:true});
        writeRoute();
      }));
      container.querySelectorAll('[data-history-csv]').forEach(button => button.addEventListener('click', () => {
        const rows = JSON.parse(button.dataset.historyCsv);
        const identity = JSON.parse(button.closest('.history-section').dataset.historyOptions).stationIdentity;
        const title = container.closest('.detail-box')?.querySelector('h2')?.textContent || '';
        const headers = identity ? ['Ключ АЗС', 'Адрес'] : [];
        const values = identity ? [identity.key, identity.address] : [];
        downloadCsv([['Объект', ...headers, ...rows[0]], ...rows.slice(1).map(row => [title, ...values, ...row])], identity ? `fueltrack-price-history-${identity.key.replace(/[^a-zA-Z0-9_-]/g,'-')}.csv` : 'fueltrack-price-history.csv');
      }));
      const wrappers = container.matches?.('.chart-wrap') ? [container] : [...container.querySelectorAll('.chart-wrap')];
      wrappers.forEach(wrap => {
        const tooltip = wrap.querySelector('.chart-tooltip');
        const chart = wrap.querySelector('.history-chart');
        const points = [...wrap.querySelectorAll('.chart-point')];
        let activeIndex = Math.min(points.length - 1, Math.max(0, Number(wrap.dataset.activeIndex ?? (points.length - 1))));
        let pinnedIndex = wrap.dataset.pinnedIndex ? Number(wrap.dataset.pinnedIndex) : null;
        const hide = () => {
          if (pinnedIndex == null) tooltip.hidden = true;
        };
        const show = index => {
          const point = points[index];
          if (!point) return;
          activeIndex = index;
          wrap.dataset.activeIndex = String(index);
          const pointBox = point.getBoundingClientRect();
          const wrapBox = wrap.getBoundingClientRect();
          tooltip.textContent = point.dataset.chartTooltip;
          tooltip.hidden = false;
          const desiredX = pointBox.left - wrapBox.left + pointBox.width / 2;
          const desiredY = pointBox.top - wrapBox.top + pointBox.height / 2;
          const halfWidth = tooltip.offsetWidth / 2;
          tooltip.style.left = `${Math.max(halfWidth + 8, Math.min(wrapBox.width - halfWidth - 8, desiredX))}px`;
          tooltip.style.top = `${Math.max(tooltip.offsetHeight + 13, desiredY)}px`;
        };
        const nearestIndex = clientX => {
          let nearest = 0;
          let distance = Infinity;
          points.forEach((point, index) => {
            const box = point.getBoundingClientRect();
            const candidate = Math.abs(clientX - (box.left + box.width / 2));
            if (candidate < distance) {
              distance = candidate;
              nearest = index;
            }
          });
          return nearest;
        };
        chart.addEventListener('pointermove', event => {
          if (pinnedIndex == null) show(nearestIndex(event.clientX));
        });
        chart.addEventListener('pointerleave', hide);
        chart.addEventListener('click', event => {
          const index = nearestIndex(event.clientX);
          pinnedIndex = pinnedIndex === index ? null : index;
          wrap.dataset.pinnedIndex = pinnedIndex == null ? '' : String(pinnedIndex);
          if (pinnedIndex == null) tooltip.hidden = true;
          else show(index);
        });
        chart.addEventListener('focus', () => show(activeIndex));
        chart.addEventListener('blur', hide);
        chart.addEventListener('keydown', event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(event.key)) return;
          event.preventDefault();
          if (event.key === 'Escape') {
            pinnedIndex = null;
            wrap.dataset.pinnedIndex = '';
            tooltip.hidden = true;
            return;
          }
          if (event.key === 'Home') activeIndex = 0;
          else if (event.key === 'End') activeIndex = points.length - 1;
          else if (event.key === 'ArrowLeft') activeIndex = Math.max(0, activeIndex - 1);
          else if (event.key === 'ArrowRight') activeIndex = Math.min(points.length - 1, activeIndex + 1);
          else pinnedIndex = pinnedIndex === activeIndex ? null : activeIndex;
          wrap.dataset.pinnedIndex = pinnedIndex == null ? '' : String(pinnedIndex);
          show(activeIndex);
        });
        if (pinnedIndex != null) show(pinnedIndex);
      });
      if (typeof ResizeObserver !== 'undefined') {
        // One observer for all live charts; disconnected sections are released.
        window.fueltrackHistoryObserver ||= new ResizeObserver(entries => {
          for (const {target:section} of entries) {
            if (!section.isConnected) { window.fueltrackHistoryObserver.unobserve(section); continue; }
            const width = Math.floor(section.clientWidth - 26);
            if (width < 240 || Math.abs(width - Number(section.dataset.chartWidth || 0)) < 2) continue;
            const wrap = section.querySelector('.chart-wrap');
            if (!wrap) continue;
            const wasFocused = wrap.contains(document.activeElement);
            section.dataset.chartWidth = width;
            const host = document.createElement('div');
            host.innerHTML = historyMarkup(JSON.parse(section.dataset.historyPoints), JSON.parse(section.dataset.historyOptions), width);
            const next = host.querySelector('.chart-wrap');
            if (wrap.dataset.activeIndex != null) next.dataset.activeIndex = wrap.dataset.activeIndex;
            next.dataset.pinnedIndex = wrap.dataset.pinnedIndex || '';
            wrap.replaceWith(next);
            wireChartTooltips(next);
            if (wasFocused) next.querySelector('.history-chart')?.focus({preventScroll:true});
          }
        });
        window.fueltrackHistorySections ||= new Set();
        for (const section of window.fueltrackHistorySections) if (!section.isConnected) {
          window.fueltrackHistoryObserver.unobserve(section); window.fueltrackHistorySections.delete(section);
        }
        const sections = container.matches?.('.history-section') ? [container] : [...container.querySelectorAll('.history-section')];
        for (const section of sections) { window.fueltrackHistorySections.add(section); window.fueltrackHistoryObserver.observe(section); }
      }
    }

    function wirePremiumControls(container = document) {
      container.querySelectorAll('[data-network-premium]').forEach(input => {
        input.checked = networkPremium;
        input.onchange = () => {
          networkPremium = input.checked; analyticsDate='';
          const inDetail = Boolean(input.closest('#network-detail'));
          renderNetworks(); writeRoute(true);
          if(inDetail) document.querySelector('#network-detail [data-network-premium]')?.focus({preventScroll:true});
        };
      });
      container.querySelectorAll('[data-region-premium]').forEach(input => {
        input.checked = regionPremium;
        input.onchange = () => {
          regionPremium = input.checked;
          const inDetail = Boolean(input.closest('#region-detail'));
          renderRegions(); writeRoute(true);
          if (inDetail) document.querySelector('#region-detail [data-region-premium]')?.focus({preventScroll:true});
        };
      });
    }

    function fuelSwitchMarkup(scope, activeFuel) {
      const buttons = `<div class="fuel-switch" role="group" aria-label="Выбор топлива для истории">${Object.entries(labels).map(([key, label]) => `<button type="button" data-history-scope="${scope}" data-history-fuel="${key}" aria-pressed="${key === activeFuel}">${label}</button>`).join('')}</div>`;
      return ['region','network'].includes(scope) ? '<div class="regional-fuel-controls">' + buttons + '<label class="premium-switch"><input type="checkbox" role="switch" data-' + scope + '-premium><span>Премиум</span></label>' + '</div>' : buttons;
    }

    function applyNetworkOrder(announce = false) {
      const keys = data.networks.map(network => ({key:network.key, name:network.name, avg:network.fuels[networkPriceKey()]?.avg}))
        .sort((a,b) => compareNetworkPrice(a,b,networkSort)).map(network => network.key);
      for (const host of [document.getElementById('network-grid'), document.querySelector('#network-list tbody')]) {
        if (!host) continue;
        const nodes = new Map([...host.children].map(node => [node.dataset.networkKey || node.querySelector('[data-network-key]')?.dataset.networkKey, node]));
        for (const key of keys) {
          const node = nodes.get(key);
          if (!node) continue;
          if (typeof host.moveBefore === 'function') host.moveBefore(node, null);
          else host.appendChild(node);
        }
      }
      document.querySelectorAll('[data-network-sort]').forEach(select => {select.value = networkSort;});
      if (announce) document.getElementById('network-order-status').textContent = `Сети: ${networkSort === 'name' ? 'по названию' : networkSort === 'asc' ? 'сначала дешевле' : 'сначала дороже'}. Сравниваются средние по АЗС с ценой выбранного топлива.`;
    }
    function renderNetworks() {
      const policy = data.meta.networkComparison;
      const grade = networkPriceKey();
      const newest = data.networks.reduce((day, network) => network.fuels[grade] && network.latestDate > day ? network.latestDate : day, '');
      const age = Math.floor((Date.now() + 3 * 3600000) / 86400000) - Date.parse(newest) / 86400000; // Moscow calendar day
      const freshness = age > policy?.staleAfterDays ? `Самой свежей цене ${age} дн. ` : '';
      const comparisonNote = observationDate ? (policy?.archiveBasis || '') : freshness + (policy?.latestBasis || '');
      const sampleNote = (network, info) => info ? networkSampleNote(policy, priceSourceName(data.meta.priceSources, network.key, info.sourceName ?? network.sourceName, Boolean(observationDate)), info.stations) : '';
      const lagNote = (network, info) => info ? networkDateNote(policy, network.latestDate, newest, Boolean(observationDate)) : '';
      const noteMarkup = note => note ? `<small class="network-context">${escapeHtml(note)}</small>` : '';
      const archiveCount = info => info?.stations == null ? 'Число АЗС с ценой неизвестно' : `${formatCount(info.stations)} АЗС с ценой`;
      document.getElementById('network-caption').textContent = `${networkPriceLabel()} · ${observationDate?`наблюдения за ${formatDate(observationDate)}`:'последние сведения каждой сети'}`;
      document.getElementById('network-comparison-note').textContent = comparisonNote;
      document.getElementById('network-date').textContent = observationDate?`Наблюдения за ${formatDate(observationDate)}`:'Сравнение опубликованных цен';
      document.getElementById('network-grid').innerHTML = data.networks.map(network => {
        const info = network.fuels[grade];
        const summaryId = `network-summary-${escapeHtml(network.key)}`;
        return `<button class="network-tile" type="button" data-network-key="${escapeHtml(network.key)}" aria-label="Перейти к истории цен: ${escapeHtml(network.name)}" aria-describedby="${summaryId}">
          <span class="name">${escapeHtml(network.name)}</span>${networkPremium && info ? `<span class="sub">${escapeHtml(info.rawFuel)}</span>` : ''}
          <span id="${summaryId}">
          <span class="price">${perLitre(info?.avg)}</span>
          <span class="sub">${info ? 'Средняя по АЗС с ценой' : 'Цена пока не опубликована'}</span>
          <span class="cohort">${info ? (observationDate ? archiveCount(info) : cohortText(info,network)) : ''}</span>
          ${noteMarkup(sampleNote(network,info))}
          <span class="range-note">${info ? `${rangeText(info)} · ${formatDate(network.latestDate)}` : ''}</span>
          ${noteMarkup(lagNote(network,info))}
          </span>
          <span class="tile-action">Перейти к истории цен →</span>
        </button>`;
      }).join('');
      const coverageLabel = observationDate ? 'АЗС с ценой' : 'С ценой / в нашем списке';
      const archiveNote = comparisonNote ? `<p class="network-archive-note">${escapeHtml(comparisonNote)}</p>` : '';
      document.getElementById('network-list').innerHTML = archiveNote + `<table class="comparison-table"><caption class="visually-hidden">Средние цены сетей за литр</caption><thead><tr><th scope="col">Сеть</th><th scope="col">Средняя, ₽/л</th><th scope="col">От — до, ₽/л</th><th scope="col"${observationDate ? '' : ' title="Доля АЗС нашего каталога с ценой выбранного топлива, не наличие топлива."'}>${coverageLabel}</th><th scope="col">Дата сбора</th><th scope="col"><span class="visually-hidden">Действие</span></th></tr></thead><tbody>` + data.networks.map(network => {
        const info = network.fuels[networkPriceKey()];
        const coverage = observationDate ? (info?.stations == null ? '—' : formatCount(info.stations)) : cohortText(info,network);
        return `<tr><td data-label="Сеть"><div class="network-table-identity"><strong>${escapeHtml(network.name)}</strong>${networkPremium && info?.rawFuel ? `<span class="network-table-grade">${escapeHtml(info.rawFuel)}</span>` : ''}${noteMarkup(sampleNote(network,info))}</div></td><td data-label="Средняя" class="money">${formatMoney(info?.avg)}</td><td data-label="От — до">${rangeText(info)}</td><td data-label="${coverageLabel}">${coverage}</td><td data-label="Дата сбора">${formatDate(info ? network.latestDate : null)}${noteMarkup(lagNote(network,info))}</td><td data-label=""><button class="button-link" type="button" data-network-key="${escapeHtml(network.key)}" aria-label="Перейти к истории цен: ${escapeHtml(network.name)}">История цен →</button></td></tr>`;
      }).join('') + '</tbody></table>';
      document.querySelectorAll('[data-fuel]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.fuel === networkFuel)));
      document.querySelectorAll('[data-network-key]').forEach(button => button.addEventListener('click', () => openNetworkHistory(button.dataset.networkKey)));
      applyNetworkOrder();
      renderNetworkDetail();
      wirePremiumControls();
    }

    function renderNetworkDetail() {
      const network = data.networks.find(item => item.key === selectedNetworkKey);
      if (!network) return;
      const info = network.fuels[networkPriceKey()];
      const points = data.networkHistory[selectedNetworkKey]?.[networkPriceKey()] || [];
      const detail = document.getElementById('network-detail');
      const distribution = info?.distribution;
      const statistics = distribution?.status === 'available'
        ? `<p>${escapeHtml(network.key === 'lukoil' && network.sourceName === 'Альфа' && !networkPremium ? networkPriceLabel() : distribution.rawFuel)} · ${formatDate(distribution.date)} · ${formatCount(distribution.stations)} АЗС с ценами. Тот же вид топлива и набор цен, что у средней выше.</p>
          <table class="comparison-table"><caption class="visually-hidden">Распределение цен по АЗС</caption><thead><tr><th scope="col">Показатель</th><th scope="col">Цена, ₽/л</th></tr></thead><tbody>
          <tr><th scope="row">Медиана</th><td data-label="Цена, ₽/л">${formatMoney(distribution.median)}</td></tr>
          <tr><th scope="row">Центральные 50% цен</th><td data-label="Цена, ₽/л">${displayedRange(distribution.q1,distribution.q3)}</td></tr>
          <tr><th scope="row">Все цены: от — до</th><td data-label="Цена, ₽/л">${displayedRange(distribution.min,distribution.max)}</td></tr>
          </tbody></table><p>Медиана — цена в середине списка, если расположить цены от меньшей к большей. Центральные 50% показывают обычный диапазон без четверти самых низких и четверти самых высоких цен. Каждая АЗС учтена один раз. Расчёт учитывает только АЗС с ценами выбранного топлива и не говорит о его наличии.</p>`
        : '<p>Недостаточно сопоставимых цен отдельных АЗС за дату сравнения. Медиана и распределение недоступны; средняя и история показаны отдельно.</p>';
      const modes = {history:'История цен', distribution:'Распределение цен', availability:'Наличие по регионам'};
      const sourceCopy = network.key === 'lukoil' && network.sourceName === 'Официальный Лукойл · пилот' ? '<p class="source-credit">Официальное приложение Лукойла · пилот. Цены известны на дату получения.</p>' : network.key === 'lukoil' && network.sourceName === 'Альфа' ? '<p class="source-credit">Источник текущих цен: Альфа · известны на дату получения. <button type="button" data-view="data" class="button-link">О смене источника</button></p>' : network.key === 'neftmagistral' && network.sourceName === 'Официальный сайт Нефтьмагистрали' ? '<p>Официальный сайт Нефтьмагистрали · цены известны на дату получения.</p>' : '';
      detail.innerHTML = `${detailHeaderMarkup()}<div class="detail-head"><div><h2 tabindex="-1">${escapeHtml(network.name)} · ${escapeHtml(info?.rawFuel && networkPremium ? info.rawFuel : networkPriceLabel())}</h2><div class="detail-summary">${info ? `<strong class="detail-price">${perLitre(info.avg)}</strong>Средняя по АЗС с ценой · ${cohortText(info,network)} · ${formatDate(network.latestDate)}` : missingNetworkPriceText()}</div></div>${fuelSwitchMarkup('network', networkFuel)}</div>${sourceCopy}<div class="detail-modes" role="group" aria-label="Сведения о сети">${Object.entries(modes).map(([key,label])=>`<button type="button" data-network-mode="${key}" aria-pressed="${networkMode===key}">${label}</button>`).join('')}</div><section data-network-panel="history" ${networkMode!=='history'?'hidden':''}>${historyMarkup(points, {heading:false, flagIndex:null, countIndex:2, segmentIndex:3, breakIndex:4, productIndex:networkPremium?5:null, fuelLabel:networkPriceLabel()})}</section><section data-network-panel="distribution" ${networkMode!=='distribution'?'hidden':''}><div class="analytics-section" data-network-statistics><div data-current-statistics>${statistics}</div><div data-network-analytics></div></div></section><section data-network-panel="availability" ${networkMode!=='availability'?'hidden':''}><div data-regional-host></div><div data-member-host></div></section><button class="availability-action" type="button" data-open-network-stations="${escapeHtml(selectedNetworkKey)}">${networkPremium ? 'Все АЗС сети — обычные цены →' : 'АЗС этой сети →'}</button>`;
      const availabilityButton=detail.querySelector('[data-network-mode="availability"]');
      if(!networkPremium && window.FuelTrackRegionalAvailability?.coverage) {
        window.FuelTrackRegionalAvailability.coverage(data.meta.siteGeneration,network.key).then(evidence=>{
          if(!availabilityButton.isConnected)return;
          if(!evidence.latest && !evidence.dates.length) availabilityButton.textContent='Наличие · нет наблюдений';
          else if(observationDate && !evidence.dates.includes(observationDate)) availabilityButton.textContent='Наличие · другие даты';
          else if(!observationDate && !evidence.latest) availabilityButton.textContent='Наличие · архив';
        }).catch(()=>{}); // Unknown coverage never disables a working legacy link.
      }
      // Selecting the mode is the user's load action, not a second disclosure.
      detail.querySelector('[data-current-statistics]').hidden = networkMode === 'distribution';
      if(networkMode==='distribution') window.FuelTrackAnalytics?.mount(detail.querySelector('[data-network-analytics]'), {
        generation:data.meta.siteGeneration, network:network.key, networkName:network.name, fuel:networkFuel, fuelName:networkPriceLabel(), premium:networkPremium,
        date:analyticsDate || observationDate, maxDate:observationDate, open:true, embedded:true,
        onUnavailable: () => { detail.querySelector('[data-current-statistics]').hidden=false; },
        onAvailable: () => { detail.querySelector('[data-current-statistics]').hidden=true; },
        onChange: state => { analyticsDate=state.date; analyticsOpen=state.open; detail.querySelector('[data-current-statistics]').hidden=analyticsOpen; writeRoute(true); },
      });
      const regionalHost=detail.querySelector('[data-regional-host]'), memberHost=detail.querySelector('[data-member-host]');
      if(networkPremium) regionalHost.innerHTML='<p>Наличие обычного топлива и цены отдельных АЗС доступны в разделе «АЗС». Этот переключатель показывает отдельно опубликованные фирменные сорта.</p>';
      else if(networkMode==='availability') window.FuelTrackRegionalAvailability?.mount(regionalHost, {
        generation:data.meta.siteGeneration, network:network.key, networkName:network.name,
        regionKeys:analyticsRegions.length?analyticsRegions:(analyticsRegion?[analyticsRegion]:[]), heatmapStatus:analyticsStatus, heatmapOrder:analyticsHeatmapOrder, observationDate, fuel:networkFuel, open:true, showStations:analyticsRegionStations,
        onOrderChange:order=>{analyticsHeatmapOrder=order;writeRoute(true);},
        onDate:day=>setObservationDate(day),
        onRegionsChange:keys=>{analyticsRegions=keys;analyticsRegion=keys.length===1?keys[0]:'';analyticsRegionStations=false;memberHost.innerHTML='';writeRoute(true);},
        onMeasureChange:status=>{analyticsStatus=status;writeRoute(true);},
        onStations:(keys,region,historical)=>{
          if(historical){
            const records=historical.stations.filter(station=>keys.includes(station.stationKey));
            if(records.length!==keys.length){memberHost.textContent='Не удалось сопоставить исторические наблюдения.';return;}
            analyticsRegion=region.regionId===null?'unknown':String(region.regionId);analyticsRegions=[analyticsRegion];analyticsRegionStations=true;writeRoute(true);
            memberHost.innerHTML=`<h3>${escapeHtml(region.regionName)} · ${records.length} наблюдавшихся АЗС</h3><p>Названия и адреса — из сохранённых наблюдений ${escapeHtml(historical.snapshotDate)}. Карточка доступна только для АЗС текущего каталога.</p><div class="ft-regional-scroll"><table class="comparison-table"><caption class="visually-hidden">Исторические наблюдения АЗС</caption><thead><tr><th scope="col">АЗС</th><th scope="col">Адрес</th><th scope="col">${labels[networkFuel]} · наличие</th><th scope="col">Подробнее</th></tr></thead><tbody>${records.map(station=>`<tr><th scope="row">${escapeHtml(station.stationName || station.stationId)}</th><td data-label="Адрес">${escapeHtml(station.address)}</td><td data-label="Наличие">${escapeHtml(availabilityLabels[station.fuels[networkFuel].status])}</td><td>${data.stations.some(current=>current.key===station.stationKey)?`<button type="button" class="button-link" data-regional-station="${escapeHtml(station.stationKey)}">История и наличие →</button>`:'Нет в текущем каталоге'}</td></tr>`).join('')}</tbody></table></div><button type="button" class="availability-action" data-historical-members-csv>CSV — все наблюдавшиеся АЗС региона</button>`;
            memberHost.querySelectorAll('[data-regional-station]').forEach(button=>button.onclick=()=>{analyticsReturnNetwork=network.key;analyticsReturnFuel=networkFuel;openStation(button.dataset.regionalStation,networkFuel);});
            memberHost.querySelector('[data-historical-members-csv]').onclick=()=>downloadCsv([['Дата','Сеть','Регион','Ключ АЗС','АЗС','Адрес','Топливо','Наличие','Дата наличия'],...records.map(station=>[historical.snapshotDate,network.name,region.regionName,station.stationKey,station.stationName,station.address,labels[networkFuel],availabilityLabels[station.fuels[networkFuel].status],station.fuels[networkFuel].observedAt])],`fueltrack-observed-stations-${historical.snapshotDate}.csv`);
            return;
          }
          const members=data.stations.filter(s=>s.networkKey===network.key && keys.includes(s.key));
          if(members.length!==keys.length){memberHost.textContent='Не удалось сопоставить список АЗС с текущими данными.';return;}
          analyticsRegion=region.regionId===null?'unknown':String(region.regionId);
          analyticsRegionStations=true;writeRoute(true);
          memberHost.innerHTML=`<h3>${escapeHtml(region.regionName)} · ${formatCount(members.length)} АЗС</h3><div class="analytics-table-wrap"><table class="comparison-table"><caption class="visually-hidden">АЗС выбранного региона</caption><thead><tr><th scope="col">АЗС</th><th scope="col">Адрес</th><th scope="col">${labels[networkFuel]}, ₽/л</th><th scope="col">Подробнее</th></tr></thead><tbody>${members.map(s=>`<tr><th scope="row">${escapeHtml(stationHeading(s))}</th><td data-label="Адрес">${escapeHtml(stationAddress(s))}</td><td data-label="Цена">${formatMoney(s.prices?.[networkFuel])}</td><td><button class="button-link" type="button" data-regional-station="${escapeHtml(s.key)}">История и наличие →</button></td></tr>`).join('')}</tbody></table></div>`;
          memberHost.querySelectorAll('[data-regional-station]').forEach(button=>button.onclick=()=>{
            analyticsReturnNetwork=network.key;analyticsReturnFuel=networkFuel;
            openStation(button.dataset.regionalStation,networkFuel);
          });
          const returning=detail.dataset.returnStation;
          if(returning){const button=memberHost.querySelector(`[data-regional-station="${CSS.escape(returning)}"]`);button?.focus();delete detail.dataset.returnStation;}
        },
      });
      detail.querySelectorAll('[data-network-mode]').forEach(button=>button.addEventListener('click',()=>{
        networkMode=button.dataset.networkMode;
        renderNetworkDetail(); wirePremiumControls(detail); writeRoute(true);
        detail.querySelector(`[data-network-mode="${networkMode}"]`)?.focus({preventScroll:true});
      }));
      detail.querySelector('[data-open-network-stations]').addEventListener('click', () => openNetworkStations(selectedNetworkKey));
      detail.querySelector('button[data-view="data"]')?.addEventListener('click', () => showView('data'));
      wireDetail(detail);
      wireChartTooltips(detail);
    }

    function openNetworkHistory(key, mode = 'history') {
      savePosition();
      rememberListOrigin(activeView, networkFuel, networkPremium);
      if(key!==selectedNetworkKey || !detailView){analyticsRegion='';analyticsRegions=[];analyticsStatus='available';analyticsRegionStations=false;analyticsDate=observationDate;}
      networkMode = mode;
      if(mode==='availability')networkPremium=false;
      analyticsReturnNetwork='';analyticsReturnFuel='';
      selectedNetworkKey = key;
      renderNetworks();
      showView('networks', true);
    }

    function regionWidth(region, allRegions) {
      const values = allRegions.map(item => item.price);
      const min = Math.min(...values);
      const max = Math.max(...values);
      return 28 + ((region.price - min) / Math.max(max - min, 1)) * 72;
    }

    function renderRegionMode() {
      const root = document.getElementById('regions');
      const client = window.FuelTrackRegionNetwork;
      const compare = Boolean(client && regionMode === 'compare' && detailView !== 'regions');
      const region = compare && matrixSample.startsWith('all:') ? Number(matrixSample.slice(4)) : null;
      const regionName = region ? Object.values(data.regions).flat().find(item=>item.id===region)?.name : '';
      root.querySelector('.region-modes').hidden = !client || detailView === 'regions' || Boolean(region);
      const title = root.querySelector('h1');
      const sampleTitle = name => { title.textContent = [name, labels[matrixFuel], 'Цены на АЗС'].filter(Boolean).join(' · '); };
      if(region) sampleTitle(regionName);
      else title.textContent = compare ? 'Регионы × сети' : 'Цены по регионам';
      for (const selector of ['#region-filters','#regions-lede','#regional-date','.master-detail'])
        root.querySelector(selector).hidden = compare;
      root.querySelectorAll('[data-region-mode]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.regionMode === regionMode)));
      const host = document.getElementById('region-network-prices');
      host.hidden = !compare;
      if (!compare || activeView !== 'regions') return;
      const matrixLink = region ? routeUrl(window.location.href,{...routeSnapshot(),detail:'',matrixSample:'',matrixNetwork:'',matrixQuery:'',stationKey:''}) : null;
      if(matrixLink)matrixLink.hash='';
      const back = region ? routeUrl(window.location.href,{...routeSnapshot(),detail:'regions',regionMode:'summary',
        regionId:region,regionFuel:matrixFuel,matrixSample:'',stationKey:''}) : null;
      if (back) back.hash='region-sampled-prices';
      const key = () => JSON.stringify([observationDate,matrixFuel,matrixMeasure,matrixNetwork,matrixQuery,matrixSample,matrixOrder]);
      if (matrixMountKey === key()) return;
      matrixMountKey = key();
      client.mount(host,{generation:data.meta.siteGeneration,date:observationDate,
        names:Object.fromEntries(data.networks.map(n=>[n.key,n.name])),fuel:matrixFuel,measure:matrixMeasure,network:matrixNetwork,query:matrixQuery,
        sample:matrixSample,stations:data.stations,stationAddress,publicStationName,
        focusStation:selectedStationKey,region,order:matrixOrder,
        regionName, sampleTitle, matrixHref:matrixLink?.href,
        backHref:back?.href,
        onRegionalChange:(network,order)=>{matrixNetwork=network;matrixOrder=order;matrixMountKey=key();writeRoute(true);},
        onSample:sample=>{matrixSample=sample;matrixMountKey='';writeRoute();renderRegionMode();},
        onStation:(key,fuel)=>{matrixReturn='yes';openStation(key,fuel);},
        onChange:state=>{matrixFuel=state.fuel;matrixMeasure=state.measure;matrixNetwork=state.network;matrixQuery=state.query;matrixMountKey=key();writeRoute(true);}});
    }

    function renderRegions() {
      const ranking = [...(data.regions[regionalKey()] || [])].sort((a,b) => b.price - a.price || a.name.localeCompare(b.name, 'ru'));
      const search = regionQuery.trim().toLocaleLowerCase('ru');
      const overviewRegions = search ? ranking.filter(region=>region.name.toLocaleLowerCase('ru').includes(search)).sort(regionEntryOrder) : [...ranking].sort(regionEntryOrder).slice(0,6);
      const fullRegions = [...ranking].sort((a,b)=>regionSort==='major'?regionEntryOrder(a,b):regionSort==='name'?regionAlpha(a,b):(regionSort==='desc'?b.price-a.price:a.price-b.price)||regionAlpha(a,b));
      const visibleRegions = search
        ? fullRegions.filter(region => region.name.toLocaleLowerCase('ru').includes(search))
        : fullRegions;
      const emptyRegions = ranking.length && search
        ? 'По этому запросу регионы не найдены. Проверьте название или очистите поиск.'
        : 'Для выбранного топлива нет сопоставимых региональных цен.';
      document.getElementById('region-preview-title').textContent = `Цены на ${regionalLabel()}`;
      document.getElementById('overview-region-filter').value=regionQuery;
      document.getElementById('region-preview-caption').textContent = `${search ? `Найдено регионов: ${formatCount(overviewRegions.length)} · ` : ''}данные на ${formatDate(data.meta.regionalDate)}`;
      document.getElementById('region-preview').innerHTML = overviewRegions.map(region => `<button class="region-mini" type="button" data-overview-region="${region.id}" aria-label="Перейти к истории цен: ${escapeHtml(region.name)}"><div class="label-line"><span>${escapeHtml(region.name)}</span><span class="money">${formatMoney(region.price)}</span></div><div class="track"><div class="bar" style="width:${regionWidth(region, overviewRegions)}%"></div></div></button>`).join('');
      document.getElementById('regions-lede').innerHTML = `${regionalLabel()} · Регионов с ценами: ${formatCount(fullRegions.length)}. <details class="coverage-details"><summary>Почему число регионов различается?</summary><p>${regionalCoverageText(fullRegions.length)}</p></details>`;
      document.getElementById('regional-date').textContent = `Данные на ${formatDate(data.meta.regionalDate)}`;
      const ranked = !search && ['asc','desc'].includes(regionSort);
      document.getElementById('region-list-caption').textContent = search
        ? `Найдено ${formatCount(visibleRegions.length)} из ${formatCount(fullRegions.length)} · ${regionalLabel()}`
        : `${formatCount(fullRegions.length)} ${pluralForm(fullRegions.length, 'регион', 'региона', 'регионов')} · ${regionalLabel()}${ranked ? ' · 1-е место — самая высокая цена' : ''}`;
      const listHead = document.getElementById('region-list-head');
      listHead.hidden = !visibleRegions.length;
      listHead.toggleAttribute('data-ranked',ranked);
      document.getElementById('region-ranking').innerHTML = visibleRegions.length
        ? visibleRegions.map(region => {
            const rank = ranked ? `<span class="rank">${String(ranking.indexOf(region) + 1).padStart(2,'0')}</span>` : '';
            const name = escapeHtml(region.name), price = formatMoney(region.price);
            return `<button class="region-row" type="button" data-region-id="${region.id}" ${ranked ? 'data-ranked' : ''} aria-label="История цен: ${name}, ${price}${ranked ? `, место ${ranking.indexOf(region)+1}` : ''}" ${region.id === selectedRegionId ? 'aria-current="true"' : ''}>${rank}<span class="region-name">${name}</span><span class="money">${price}</span><span class="region-row-action">История цен →</span></button>`;
          }).join('')
        : `<div class="ranking-empty">${emptyRegions}</div>`;
      document.querySelectorAll('[data-region-fuel]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.regionFuel === regionFuel)));
      document.querySelectorAll('[data-region-id]').forEach(button => button.addEventListener('click', () => openRegion(Number(button.dataset.regionId))));
      document.querySelectorAll('[data-overview-region]').forEach(button => button.addEventListener('click', () => openRegion(Number(button.dataset.overviewRegion), regionFuel)));
      wirePremiumControls();
      if (!overviewRegions.length) document.getElementById('region-preview').innerHTML = `<p>${emptyRegions}</p>`;
      if (!restoringRoute) renderRegionMode();
      renderRegionDetail();
      const detail = document.getElementById('region-detail');
      if (selectedRegionId != null) {
        detail.insertAdjacentHTML('afterbegin', detailHeaderMarkup());
        detail.querySelector('.detail-head')?.insertAdjacentHTML('beforeend', fuelSwitchMarkup('region', regionFuel));
        detail.querySelector('h2')?.setAttribute('tabindex', '-1');
        wireDetail(detail);
      }
    }

    function renderRegionDetail() {
      const detail = document.getElementById('region-detail');
      const region = (data.regions[regionalKey()] || []).find(item => item.id === selectedRegionId);
      const namedRegion = region || ['ai_92', 'ai_95', 'diesel']
        .flatMap(fuel => data.regions[fuel])
        .find(item => item.id === selectedRegionId);
      if (!namedRegion) {
        detail.classList.add('detail-placeholder');
        detail.innerHTML = '<h2>Выберите регион</h2><p>Выберите строку рейтинга, чтобы открыть историю цен.</p>';
        return;
      }
      const points = data.regionHistory[String(namedRegion.id)]?.[regionalKey()] || [];
      const addSampleLink = () => {
        if (!window.FuelTrackRegionNetwork || regionPremium) return;
        const target = routeUrl(window.location.href, {...routeSnapshot(),view:'regions',detail:'',regionMode:'compare',
          regionId:selectedRegionId,matrixSample:'all:'+selectedRegionId,matrixFuel:regionFuel,matrixNetwork:'',matrixQuery:'',matrixOrder:'asc',stationKey:''});
        const link=document.createElement('a');
        link.className='button-link';link.id='region-sampled-prices';link.href=target;
        link.hash='';
        link.textContent='Цены на АЗС региона →';
        detail.querySelector('.detail-head').after(link);
      };
      if (!region) {
        const currentPoint = points.find(point => point[0] === data.meta.regionalDate);
        const excludedCurrentPrice = currentPoint && currentPoint[2] === false;
        detail.classList.remove('detail-placeholder');
        detail.innerHTML = `<div class="detail-head"><div><h2>${escapeHtml(namedRegion.name)} · ${regionalLabel()}</h2><div class="detail-summary">${excludedCurrentPrice ? `${formatMoney(currentPoint[1])} на ${formatDate(data.meta.regionalDate)}` : `Нет сведений на ${formatDate(data.meta.regionalDate)}`}</div></div></div><p>${excludedCurrentPrice ? 'Цена опубликована источником, но не включена в текущий рейтинг: она резко отличается от сопоставимых значений. В истории она сохранена и отмечена жёлтым.' : 'Для выбранного топлива нет текущей цены, подходящей для сравнения.'}</p>${historyMarkup(points, {flagIndex:2, fuelLabel:regionalLabel()})}`;
        addSampleLink();
        wireChartTooltips(detail);
        return;
      }
      const note = region.includedInDefaultAggregates
        ? 'Цена опубликована источником. На конкретной АЗС она может отличаться.'
        : 'В истории этого региона есть резкие изменения. Они показаны отдельно от основной линии, чтобы не искажать общую динамику.';
      detail.classList.remove('detail-placeholder');
      detail.innerHTML = `<div class="detail-head"><div><h2>${escapeHtml(region.name)} · ${regionalLabel()}</h2><div class="detail-summary">${formatMoney(region.price)} на ${formatDate(data.meta.regionalDate)}</div></div></div><p>${note}</p>${historyMarkup(points, {flagIndex:2, fuelLabel:regionalLabel()})}`;
      addSampleLink();
      wireChartTooltips(detail);
    }

    function openRegion(id, fuelId = regionFuel) {
      savePosition();
      rememberListOrigin(activeView, regionFuel, regionPremium);
      regionMode = 'summary';
      selectedRegionId = id;
      regionFuel = fuelId;
      renderRegions();
      showView('regions', true);
    }

    function stationCountText(count, visible) {
      if (!count) return 'АЗС не найдены';
      return count > visible ? `Найдено ${formatCount(count)} АЗС · показаны первые ${visible}` : `Найдено ${formatCount(count)} АЗС`;
    }

    function stationSearchText(station) {
      return [station.network, station.name, station.id, station.city, station.address].join(' ').toLocaleLowerCase('ru');
    }

    function stationPriceDate(station) {
      if (station.observedAt) return `Данные о ценах получены: ${formatObserved(station.observedAt)}`;
      return observationDate ? 'За выбранный день нет цен' : 'Текущие цены не опубликованы';
    }

    const availabilityLabels = {
      available: 'Есть по данным источника',
      maybe_available: 'Возможно, есть',
      not_available: 'Нет по данным источника',
      unknown: 'Нет сведений',
    };

    function availabilityFuelName(record) {
      const keepsSourceName = record.isBranded
        || ['branded', 'premium', 'seasonal'].includes(record.variant);
      if (keepsSourceName && record.fuelRaw) return record.fuelRaw;
      return labels[record.fuelId] || record.fuelName || record.fuelRaw || 'Топливо';
    }

    function availabilityFuelSort(left, right) {
      const fuelOrder = {ai_92: 0, ai_95: 1, diesel: 2};
      const variantOrder = {standard: 0, branded: 1, premium: 2, seasonal: 3};
      return (fuelOrder[left.fuelId] ?? 10) - (fuelOrder[right.fuelId] ?? 10)
        || (variantOrder[left.variant] ?? 10) - (variantOrder[right.variant] ?? 10)
        || availabilityFuelName(left).localeCompare(availabilityFuelName(right), 'ru');
    }

    function availabilityIsStale(record, source) {
      const explicitStaleAt = source?.stale_at;
      const observedAt = Date.parse(record.observedAt || '');
      const freshnessHours = Number(source?.freshness_window_hours || 36);
      const staleAt = Number.isFinite(observedAt)
        ? observedAt + freshnessHours * 3600000
        : Date.parse(explicitStaleAt || '');
      return Number.isFinite(staleAt) && staleAt < Date.now();
    }

    function availabilityRecordMarkup(record, source, {historical=false}={}) {
      const status = availabilityLabels[record.status] || availabilityLabels.unknown;
      const isStale = !historical && availabilityIsStale(record, source);
      const publicStatus = isStale
        ? `Последний статус — ${status.toLocaleLowerCase('ru')}`
        : status;
      const observedText = record.observedAt
        ? `${historical ? 'Дата наблюдения:' : isStale ? 'Последние сведения получены' : 'Получено'} ${formatAvailabilityObserved(record.observedAt)}`
        : 'Дата наблюдения не указана';
      return `<div class="availability-item ${isStale ? 'is-stale' : ''}"><strong>${escapeHtml(availabilityFuelName(record))}</strong><span class="availability-state ${escapeHtml(record.status)}">${escapeHtml(publicStatus)}</span><time datetime="${escapeHtml(record.observedAt || '')}">${escapeHtml(observedText)}</time></div>`;
    }

    function availabilityCoverageText(source) {
      if (!source) return '';
      if (source.catalog_drop_detected) {
        return 'Сеть передала заметно меньше АЗС, чем обычно. Прежние статусы сохранены до следующей проверки.';
      }
      const observed = Number(source.observed_station_count);
      const explicit = Number(source.explicit_status_station_count);
      const fresh = Number(source.fresh_station_count);
      const catalog = Number(source.catalog_station_count);
      if (fresh > 0 && catalog > 0) {
        const dated = source.latest_observed_at ? ` от ${formatAvailabilityObserved(source.latest_observed_at)}` : '';
        return `В последнем сборе${dated} сведения о наличии получены по ${formatCount(fresh)} из ${formatCount(catalog)} АЗС сети. Дата каждого статуса указана отдельно.`;
      }
      if (explicit > 0 && catalog > 0) {
        if (source.completeness === 'full' && explicit === catalog) {
          return `Сведения о наличии получены по всем ${formatCount(catalog)} АЗС сети.`;
        }
        return `В последнем обновлении сведения получены по ${formatCount(explicit)} из ${formatCount(catalog)} АЗС сети.`;
      }
      if (observed > 0 && catalog > 0) {
        return `В последнем обновлении есть данные по ${formatCount(observed)} из ${formatCount(catalog)} АЗС сети, но без сведений о наличии.`;
      }
      if (source.completeness === 'partial') {
        return 'Источник передал сведения не для всех АЗС сети.';
      }
      return '';
    }

    function availabilityHistoryMarkup(products) {
      if (!products.length) return '<p>Предыдущих наблюдений для этой АЗС пока нет.</p>';
      return [...products].sort(availabilityFuelSort).map(product => {
        const points = [...(product.points || [])].filter(point=>!observationDate || point[0]<=observationDate).slice(-12).reverse();
        const rows = points.map(point => `<div class="availability-history-row"><time datetime="${escapeHtml(point[0])}">${formatDate(point[0])}</time><span>${escapeHtml(availabilityLabels[point[1]] || availabilityLabels.unknown)}</span></div>`).join('');
        return `<div class="availability-history"><h4>${escapeHtml(availabilityFuelName(product))}</h4><div class="availability-history-list">${rows}</div></div>`;
      }).join('') + '<p class="availability-note">Показаны последние опубликованные наблюдения. Даты без сведений пропущены.</p>';
    }

    function availabilityHistoryControlMarkup() {
      return '<button class="availability-action" type="button" data-availability-history aria-expanded="false" aria-controls="availability-history-result">Показать предыдущие статусы</button><div id="availability-history-result" data-availability-history-result></div>';
    }

    function wireAvailabilityHistory(current, station, token, signal) {
      const historyButton = current.querySelector('[data-availability-history]');
      if (!historyButton) return;
      let loading = false;
      let loaded = false;
      historyButton.addEventListener('click', async () => {
        if (loading || token !== stationAvailabilityToken) return;
        const historyResult = current.querySelector('[data-availability-history-result]');
        if (loaded) {
          historyResult.hidden = !historyResult.hidden;
          historyButton.setAttribute('aria-expanded', String(!historyResult.hidden));
          historyButton.textContent = historyResult.hidden ? 'Показать предыдущие статусы' : 'Скрыть предыдущие статусы';
          return;
        }
        loading = true;
        // Keep the focused control in the tab order while suppressing duplicate requests.
        historyButton.setAttribute('aria-disabled', 'true');
        historyButton.textContent = 'Загружаем историю…';
        historyButton.setAttribute('aria-expanded', 'true');
        historyResult.hidden = false;
        historyResult.setAttribute('aria-busy', 'true');
        historyResult.innerHTML = '<p>Загружаем предыдущие статусы…</p>';
        try {
          const products = await availabilityClient.loadStationHistory(
            station.key,
            station.networkKey,
            signal,
          );
          if (token !== stationAvailabilityToken) return;
          historyResult.innerHTML = availabilityHistoryMarkup(products);
          loaded = true;
          historyButton.textContent = 'Скрыть предыдущие статусы';
        } catch (error) {
          if (error.name === 'AbortError' || token !== stationAvailabilityToken) return;
          historyResult.innerHTML = '<p>Не удалось загрузить предыдущие наблюдения. Попробуйте ещё раз.</p>';
          historyButton.textContent = 'Попробовать снова';
        } finally {
          loading = false;
          historyButton.setAttribute('aria-disabled', 'false');
          historyResult.setAttribute('aria-busy', 'false');
        }
      });
    }

    async function loadStationAvailability(station, token, signal) {
      const container = document.querySelector('[data-station-availability]');
      if (!container || token !== stationAvailabilityToken) return;
      if(observationDate) {
        try {
          const point=await loadHistoricalDay(station.networkKey,observationDate);
          if(token!==stationAvailabilityToken)return;
          const record=point?.stations.find(row=>row.stationKey===station.key);
          container.setAttribute('aria-busy','false');
          const day=formatDate(observationDate);
          container.innerHTML=record ? `<p>Наличие по сводке за ${day}. Даты цен указаны отдельно.</p>${Object.entries(record.fuels).map(([fuel,row])=>availabilityRecordMarkup({fuelId:fuel,status:row.status,observedAt:row.observedAt},null,{historical:true})).join('')}${availabilityHistoryControlMarkup()}` : `<p>В сводке за ${day} нет сведений о наличии на этой АЗС. Статусы из других сводок не подставлены.</p>${availabilityHistoryControlMarkup()}`;
          wireAvailabilityHistory(container,station,token,signal);
        } catch(_) {if(token===stationAvailabilityToken){container.setAttribute('aria-busy','false');container.innerHTML='<p>Не удалось прочитать наличие за выбранный день. Цены доступны отдельно.</p>';}}
        return;
      }
      if (!availabilityClient) {
        container.setAttribute('aria-busy', 'false');
        container.innerHTML = '<p>Сведения о наличии топлива пока не публикуются.</p>';
        return;
      }
      try {
        const result = await availabilityClient.loadStationLatest(
          station.key,
          station.networkKey,
          signal,
        );
        if (token !== stationAvailabilityToken) return;
        const current = document.querySelector('[data-station-availability]');
        if (!current) return;
        current.setAttribute('aria-busy', 'false');
        if (result.packageEmpty) {
          current.innerHTML = '<p>Сведения о наличии топлива пока не публикуются.</p>';
          return;
        }
        if (!result.supported) {
          current.innerHTML = '<p>Для этой сети сведения о наличии топлива пока не публикуются.</p>';
          return;
        }
        if (!result.records.length) {
          current.innerHTML = `<p>Текущих сведений о наличии топлива для этой АЗС пока нет.</p>${availabilityCoverageText(result.source) ? `<p class="availability-note">${escapeHtml(availabilityCoverageText(result.source))}</p>` : ''}${result.historyAvailable ? availabilityHistoryControlMarkup() : ''}`;
          wireAvailabilityHistory(current, station, token, signal);
          return;
        }
        const sorted = [...result.records].sort(availabilityFuelSort);
        const base = sorted.filter(record => ['ai_92', 'ai_95', 'diesel'].includes(record.fuelId) && record.defaultVisible && !record.isBranded && (record.variant === 'standard' || (record.fuelId === 'diesel' && record.variant === 'seasonal')));
        const other = sorted.filter(record => !base.includes(record));
        const coverage = availabilityCoverageText(result.source);
        const sourceNote = document.querySelector('[data-availability-source-note]');
        if (sourceNote) sourceNote.hidden = false;
        current.innerHTML = `${base.length ? `<div class="availability-grid">${base.map(record => availabilityRecordMarkup(record, result.source)).join('')}</div>` : '<p>Для основных видов топлива сведений пока нет.</p>'}${other.length ? `<details class="availability-more"><summary>Другие виды топлива</summary><div class="availability-grid">${other.map(record => availabilityRecordMarkup(record, result.source)).join('')}</div></details>` : ''}${coverage ? `<p class="availability-note">${escapeHtml(coverage)}</p>` : ''}${result.historyAvailable ? availabilityHistoryControlMarkup() : ''}`;
        wireAvailabilityHistory(current, station, token, signal);
      } catch (error) {
        if (error.name === 'AbortError' || token !== stationAvailabilityToken) return;
        const current = document.querySelector('[data-station-availability]');
        if (!current) return;
        current.setAttribute('aria-busy', 'false');
        if (['package_missing', 'generation_mismatch'].includes(error.code)) {
          current.innerHTML = '<p>Сведения о наличии топлива пока не опубликованы.</p>';
          return;
        }
        current.innerHTML = '<p>Не удалось загрузить сведения о наличии топлива.</p><button class="availability-action" type="button" data-availability-retry>Попробовать снова</button>';
        current.querySelector('[data-availability-retry]').addEventListener('click', () => openStation(station.key));
      }
    }

    function stationListStatus(station) {
      const value = stationStatusList?.stations?.[station.key]?.[stationStatusFuel];
      return {status: value?.[0] || 'unknown', observedAt: value?.[1] || ''};
    }

    async function loadHistoricalStationStatuses(day) {
      const index = await loadHistoricalIndex();
      const networks = [...new Set(index.networks)].filter(key=>index.dates[key]?.includes(day));
      const points = await Promise.all(networks.map(key=>loadHistoricalDay(key,day)));
      const stations = points.flatMap(point=>point?.stations || []);
      return {stations:Object.fromEntries(stations.map(station=>[
        station.stationKey,
        Object.fromEntries(Object.entries(station.fuels).map(([fuel,row])=>[fuel,[row.status,row.observedAt]])),
      ]))};
    }

    async function loadStationStatusList() {
      if (stationStatusState === 'loading' || stationStatusState === 'ready') return;
      const render = () => {
        const key = document.activeElement?.dataset?.stationKey;
        const retryFocused = document.activeElement?.id === 'station-status-retry';
        renderStations();
        if (key) visibleControl(`#stations [data-station-key="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
        if (retryFocused) document.getElementById('station-status').focus({preventScroll:true});
      };
      stationStatusState = 'loading';
      const requestedDate=observationDate, request=observationRequest;
      render();
      try {
        let result;
        if(requestedDate){
          result=await loadHistoricalStationStatuses(requestedDate);
        } else {if (!baseAvailabilityClient?.loadList) throw new Error('Availability list client unavailable');result=await baseAvailabilityClient.loadList();}
        if(request!==observationRequest || requestedDate!==observationDate)return;
        stationStatusList=result;
        stationStatusState = 'ready';
      } catch (_) {
        if(request!==observationRequest || requestedDate!==observationDate)return;
        stationStatusState = 'error';
      }
      render();
    }

    function stationListStatusMarkup(station) {
      if (!stationStatus || stationStatusState !== 'ready') return '';
      const record = stationListStatus(station);
      const date = record.observedAt ? `${formatAvailabilityObserved(record.observedAt)}${!observationDate && availabilityIsStale(record, null) ? ' · Сведения старше 36 ч' : ''}` : 'Дата статуса не опубликована';
      return `<span class="muted">Наличие ${labels[stationStatusFuel]}: ${escapeHtml(availabilityLabels[record.status])}<br><time datetime="${escapeHtml(record.observedAt)}">${escapeHtml(date)}</time></span>`;
    }

    function filteredStations() {
      const search = stationQuery.trim().toLocaleLowerCase('ru');
      return data.stations.filter(station => (!activeNetwork || station.networkKey === activeNetwork) && (!search || stationSearchText(station).includes(search))
        && (!stationStatus || stationStatusState !== 'ready' || stationListStatus(station).status === stationStatus));
    }

    function renderStations() {
      if (stationStatus && stationStatusState === 'idle') { loadStationStatusList(); return; }
      const statusMessage = document.getElementById('station-status-message');
      statusMessage.hidden = !stationStatus;
      statusMessage.setAttribute('aria-busy', stationStatusState === 'loading' ? 'true' : 'false');
      statusMessage.innerHTML = !stationStatus ? '' : stationStatusState === 'ready'
        ? `<p>Наличие ${labels[stationStatusFuel]}: ${escapeHtml(availabilityLabels[stationStatus])}. ${observationDate ? `В фильтре — статусы из сводки за ${formatDate(observationDate)}. В списке указано, когда получен каждый статус.` : 'Фильтр учитывает последние известные статусы. Проверьте дату в списке: сведения могли устареть.'} «Нет сведений» не означает, что топлива нет.</p>`
        : stationStatusState === 'error'
          ? '<p>Не удалось загрузить фильтр наличия. Ниже показаны АЗС и цены без этого фильтра; выбор статуса пока не применён.</p><button class="availability-action" type="button" id="station-status-retry">Попробовать снова</button><button class="availability-action" type="button" id="station-status-clear">Показать АЗС без фильтра наличия</button>'
          : '<p>Загружаем фильтр наличия… Ниже показаны АЗС и цены без этого фильтра; CSV будет доступен после загрузки.</p>';
      document.getElementById('station-status-retry')?.addEventListener('click', loadStationStatusList);
      document.getElementById('station-status-clear')?.addEventListener('click', () => {
        stationStatus = ''; document.getElementById('station-status').value = ''; renderStations(); writeRoute(true);
      });
      const filtered = filteredStations();
      const visible = filtered.slice(0, stationLimit);
      document.getElementById('stations-table').innerHTML = visible.map(station => {
        const name = publicStationName(station);
        return `<tr class="station-row"><td class="network-cell"><strong>${escapeHtml(station.network)}</strong>${name ? `<span class="muted">${escapeHtml(name)}</span>` : ''}${stationListStatusMarkup(station)}</td><td>${escapeHtml(stationAddress(station))}</td><td class="price-cell">${formatMoney(station.prices.ai_92)}</td><td class="price-cell">${formatMoney(station.prices.ai_95)}</td><td class="price-cell">${formatMoney(station.prices.diesel)}</td><td><time datetime="${escapeHtml(station.observedAt)}">${formatObserved(station.observedAt)}</time></td><td><button class="station-history-action" type="button" data-station-key="${escapeHtml(station.key)}" aria-label="Открыть историю цен: ${escapeHtml(stationHeading(station))}, ${escapeHtml(stationAddress(station))}">История цен →</button></td></tr>`;
      }).join('');
      document.getElementById('stations-mobile').innerHTML = visible.map(station => `<button class="station-card" type="button" data-station-key="${escapeHtml(station.key)}" aria-label="Открыть историю цен: ${escapeHtml(stationHeading(station))}, ${escapeHtml(stationAddress(station))}"><strong>${escapeHtml(stationHeading(station))}</strong><span>${escapeHtml(stationAddress(station))}</span>${stationPrices(station)}<time datetime="${escapeHtml(station.observedAt)}">${stationPriceDate(station)}</time>${stationListStatusMarkup(station)}</button>`).join('');
      const count = document.getElementById('station-count');
      count.textContent = stationCountText(filtered.length, visible.length);
      count.className = `status ${filtered.length ? 'neutral' : 'warn'}`;
      document.getElementById('download-stations').disabled = filtered.length === 0 || Boolean(stationStatus && stationStatusState !== 'ready');
      document.querySelector('.station-desktop').hidden = filtered.length === 0;
      document.getElementById('stations-mobile').hidden = filtered.length === 0;
      document.getElementById('empty-result-state').hidden = filtered.length !== 0;
      document.getElementById('load-more-stations').hidden = filtered.length <= visible.length;
      document.getElementById('clear-station-filter').hidden = !stationQuery && !activeNetwork && !stationStatus;
      document.querySelectorAll('[data-station-key]').forEach(row => {
        row.addEventListener('click', () => openStation(row.dataset.stationKey));
      });
    }

    function stationHistoryFor(key, signal) {
      if (Object.prototype.hasOwnProperty.call(data, 'stationHistory')) {
        return Promise.resolve(data.stationHistory[key] || {});
      }
      if (!priceHistoryClient) {
        return Promise.reject(new Error('Station price-history client is unavailable'));
      }
      return priceHistoryClient.loadStationHistory(key, signal).then(history=>observationDate?Object.fromEntries(Object.entries(history).map(([fuel,points])=>[fuel,points.filter(point=>point[0]<=observationDate)])):history);
    }

    function wireStationHistory(detail, key, history, fuelId = null) {
      const available = Object.keys(history).filter(fuel => history[fuel]?.length);
      const chosenFuel = labels[fuelId] ? fuelId : stationFuel;
      const switchHost = detail.querySelector('[data-station-history-switch]');
      const historyHost = detail.querySelector('[data-station-price-history]');
      const focusedFuel = switchHost.contains(document.activeElement) ? document.activeElement.dataset.historyFuel : null;
      stationFuel = chosenFuel;
      switchHost.innerHTML = fuelSwitchMarkup('station', chosenFuel);
      switchHost.querySelectorAll('[data-history-scope="station"]').forEach(button => {
        button.title = !available.includes(button.dataset.historyFuel) ? 'Для этого топлива история пока недоступна' : '';
        button.addEventListener('click', () => {
          savePosition();
          wireStationHistory(detail, key, history, button.dataset.historyFuel);
          switchHost.querySelector(`[data-history-fuel="${stationFuel}"]`)?.focus({preventScroll:true});
          writeRoute();
        });
      });
      historyHost.setAttribute('aria-busy', 'false');
      historyHost.innerHTML = historyMarkup(
        history[chosenFuel] || [],
        {flagIndex:null, pointKind:'daily', segmentIndex:2, fuelLabel:labels[chosenFuel], stationIdentity:{key,address:stationAddress(data.stations.find(item=>item.key===key))}},
      );
      wireChartTooltips(historyHost);
      if (focusedFuel) switchHost.querySelector(`[data-history-fuel="${focusedFuel}"]`)?.focus({preventScroll:true});
    }

    async function openStation(key, fuelId = null) {
      const station = data.stations.find(item => item.key === key);
      if (!station) return;
      savePosition();
      const alreadyOpen = detailView === 'stations' && selectedStationKey === key;
      const restoreFuelFocus = alreadyOpen && document.activeElement?.matches('[data-history-scope="station"]');
      selectedStationKey = key;
      stationAvailabilityController?.abort();
      stationAvailabilityController = new AbortController();
      const availabilityToken = ++stationAvailabilityToken;
      const currentFuels = Object.keys(station.prices || {}).filter(fuel => labels[fuel]);
      const chosenFuel = labels[fuelId] ? fuelId : stationFuel;
      stationFuel = chosenFuel;
      const detail = document.getElementById('station-detail');
      detail.hidden = false;
      detail.innerHTML = `<div class="detail-head"><div><h2>${escapeHtml(stationHeading(station))}</h2><div class="detail-summary">${escapeHtml(stationAddress(station))} · ${stationPriceDate(station)}</div></div><div data-station-history-switch>${fuelSwitchMarkup('station', chosenFuel)}</div></div>${stationPrices(station)}<section class="availability-panel" aria-labelledby="station-availability-title"><div class="availability-head"><div><h3 id="station-availability-title">Наличие топлива</h3><p data-availability-source-note hidden>Статусы получены из опубликованных данных источника.</p></div></div><div data-station-availability aria-live="polite" aria-busy="true"><p>Загружаем сведения…</p></div></section><div data-station-price-history aria-live="polite" aria-busy="true"><p>Загружаем историю цен…</p></div>`;
      detail.querySelectorAll('[data-history-scope="station"]').forEach(button => {
        button.addEventListener('click', () => openStation(key, button.dataset.historyFuel));
      });
      detail.insertAdjacentHTML('afterbegin', detailHeaderMarkup());
      detail.querySelector('.station-prices').insertAdjacentHTML('afterend', stationAdditionalPrices(station));
      detail.querySelector('h2').setAttribute('tabindex', '-1');
      wireDetail(detail);
      loadStationAvailability(
        station,
        availabilityToken,
        stationAvailabilityController.signal,
      );
      showView('stations', true, alreadyOpen);
      if (restoreFuelFocus) detail.querySelector(`[data-history-fuel="${chosenFuel}"]`)?.focus({preventScroll:true});
      try {
        const history = await stationHistoryFor(
          key,
          stationAvailabilityController.signal,
        );
        if (availabilityToken !== stationAvailabilityToken) return;
        wireStationHistory(detail, key, history, chosenFuel);
      } catch (error) {
        if (error.name === 'AbortError' || availabilityToken !== stationAvailabilityToken) return;
        const historyHost = detail.querySelector('[data-station-price-history]');
        historyHost.setAttribute('aria-busy', 'false');
        historyHost.innerHTML = '<p>Не удалось загрузить историю цен. Текущие цены доступны выше.</p><button class="availability-action" type="button" data-price-history-retry>Попробовать снова</button>';
        historyHost.querySelector('[data-price-history-retry]').addEventListener('click', () => openStation(key, fuelId));
      }
    }

    function openNetworkStations(key) {
      savePosition();
      analyticsReturnNetwork='';analyticsReturnFuel='';
      activeNetwork = key;
      stationFuel = networkFuel;
      stationQuery = '';
      stationLimit = 50;
      document.getElementById('station-filter').value = '';
      document.getElementById('station-network-filter').value = key;
      renderStations();
      showView('stations');
      document.getElementById('stations-title').setAttribute('tabindex', '-1');
      document.getElementById('stations-title').focus({preventScroll:true});
    }

    function showView(id, detail = false, keepPosition = false) {
      if (!detail) returnView = returnFuel = returnPremium = '';
      if(!detail || id!=='stations')matrixReturn='';
      if(!detail || id!=='stations') { analyticsReturnNetwork=''; analyticsReturnFuel=''; }
      activeView = id;
      detailView = detail ? id : '';
      // Overview has one base grade, including old links and returns from other lists.
      if (id === 'overview' && regionFuel !== networkFuel) { regionFuel = networkFuel; renderRegions(); }
      if (id === 'data') renderDataCoverageCopy();
      document.querySelectorAll('.view').forEach(view => view.classList.toggle('active', view.id === id));
      document.querySelectorAll('.view').forEach(view => view.classList.toggle('detail-open', detail && view.id === id));
      document.getElementById('station-detail').hidden = !(detail && id === 'stations');
      if (id === 'regions') renderRegionMode();
      document.querySelectorAll('.nav > button[data-view]').forEach(button => {
        if (button.dataset.view === id) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
      writeRoute();
      if (!restoringRoute && !keepPosition) {
        window.scrollTo(0, 0);
        const heading = document.querySelector(`#${id} ${detail ? '.detail-box h2' : 'h1'}`);
        heading?.setAttribute('tabindex', '-1');
        heading?.focus({preventScroll:true});
      }
    }

    function renderDataCoverageCopy() {
      const policy = data.meta.priceSources;
      const sourceRows = data.networks.map(network => {
        if (!network.latestDate) return [network.name, policy?.unobserved || 'Нет наблюдений', '—'];
        const source = priceSourceName(policy, network.key, network.sourceName, Boolean(observationDate));
        const meaning = policy?.retrievalOnly.includes(source) ? policy.retrievalDate : policy?.collectionDate;
        return [network.name, source || policy?.unrecorded || 'Не указан в сводке', meaning || 'Дата сбора цен'];
      });
      const headers = ['Сеть', 'Источник', 'Что означает дата'];
      const sourceTable = `<table class="comparison-table"><caption class="visually-hidden">Источники цен по сетям</caption><thead><tr>${headers.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${sourceRows.map(values=>`<tr>${values.map((value,i)=>`<td data-label="${headers[i]}">${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      document.getElementById('data-sources-copy').innerHTML = sourceTable;
      const regionalCount = (data.regions[regionalKey()] || []).length;
      document.getElementById('data-coverage-copy').textContent = `Сейчас в базе ${formatCount(data.meta.stationCount)} АЗС по ${formatCount(data.meta.networkCount)} сетям. Это не полный каталог каждой сети. Цены показаны только там, где источник передал числовое значение; отсутствие цены не означает закрытие заправки или отсутствие топлива. ${regionalCoverageText(regionalCount)}`;
      const availabilityCount = Number(data.meta.availabilityStationCount || 0);
      const availabilityNetworks = data.meta.availabilityNetworks || [];
      document.getElementById('data-availability-copy').textContent = availabilityCount
        ? `Сведения о наличии топлива опубликованы для ${formatCount(availabilityCount)} АЗС${availabilityNetworks.length ? `: ${availabilityNetworks.join(', ')}` : ''}. Они обновляются отдельно от цен и доступны только там, где источник передал статус.`
        : 'Сведения о наличии топлива пока не опубликованы. Их отсутствие не означает, что топлива нет на АЗС.';
    }

    async function restoreRoute(route, position = {}, {replace=false} = {}) {
      route = FuelTrackRoutes.sanitize(route);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(route.observationDate || '') ? route.observationDate : '';
      if ((date!==observationDate || requestedObservationDate!==null) && !await setObservationDate(date,{
        render:false, onRetry:()=>restoreRoute(route,position,{replace:true}),
        onChange:next=>restoreRoute({...route,observationDate:next,analyticsDate:next},{listPositions:position.listPositions},{replace:true})
      })) return;
      restoringRoute = true;
      Object.assign(listPositions, position.listPositions || {});
      const resolved = FuelTrackRoutes.resolve(route, {
        data, labels, availabilityLabels, observationDate, hasMatrix: Boolean(window.FuelTrackRegionNetwork),
      });
      const {view, openDetail} = resolved;
      ({
        networkFuel, regionPremium, networkPremium, regionFuel, stationFuel,
        stationStatusFuel, stationStatus, historyPeriod, analyticsDate, analyticsOpen,
        networkMode, analyticsRegion, analyticsRegions, analyticsStatus, analyticsHeatmapOrder,
        analyticsRegionStations, analyticsReturnNetwork, analyticsReturnFuel, regionSort, regionMode,
        matrixFuel, matrixMeasure, matrixNetwork, matrixQuery, matrixSample,
        matrixOrder, matrixReturn, networkSort, regionQuery, stationQuery,
        activeNetwork, stationLimit, selectedNetworkKey, selectedRegionId, selectedStationKey,
        returnView, returnFuel,
        returnPremium,
      } = resolved);
      document.getElementById('station-filter').value = stationQuery;
      document.getElementById('station-network-filter').value = activeNetwork;
      document.getElementById('station-status-fuel').value = stationStatusFuel;
      document.getElementById('station-status').value = stationStatus;
      document.getElementById('station-availability-filter').open = Boolean(stationStatus);
      document.getElementById('region-filter').value = regionQuery;
      document.getElementById('region-sort').value = regionSort;
      renderFreshnessCopy(); renderNetworks(); renderRegions(); renderStations();
      // A removed/invalid entity returns to its usable list, never an empty card.
      showView(view, openDetail);
      if (openDetail && view === 'stations') openStation(route.stationKey, stationFuel);
      restoringRoute = false;
      if (replace) writeRoute(true);
      requestAnimationFrame(() => {
        if (view==='regions' && openDetail && window.location?.hash==='#region-sampled-prices') {
          const entry=document.getElementById('region-sampled-prices');
          entry?.focus();return;
        }
        if (position.focus) visibleControl(`#${view} ${position.focus}`)?.focus({preventScroll:true});
        window.scrollTo(0, position.y || 0);
      });
      return true;
    }

    window.addEventListener('popstate', event => {
      stationAvailabilityController?.abort();
      stationAvailabilityToken++;
      restoreRoute(event.state?.route || readRoute(window.location.href), event.state || {});
    });

    // Save live filters without creating a browser-history entry for each keystroke.
    document.addEventListener('input', event => {
      if (event.target.matches('#station-filter, #region-filter')) writeRoute(true);
    });
    document.addEventListener('change', event => {
      if (event.target.matches('#station-network-filter, #region-sort')) writeRoute(true);
    });
    document.getElementById('observation-date').onchange=event=>setObservationDate(event.target.value);
    document.querySelectorAll('[data-network-sort]').forEach(select => {
      select.onchange=event=>{networkSort=event.target.value;applyNetworkOrder(true);writeRoute(true);};
    });

    document.querySelectorAll('.nav > button[data-view]').forEach(button => button.addEventListener('click', () => { savePosition(); showView(button.dataset.view); }));
    document.querySelectorAll('[data-region-mode]').forEach(button => button.addEventListener('click', () => {
      const next = button.dataset.regionMode;
      if (!window.FuelTrackRegionNetwork || next === regionMode) return;
      regionMode = next;
      matrixSample = '';
      matrixMountKey = '';
      renderRegionMode();
      writeRoute();
    }));
    document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => showView(button.dataset.go)));
    document.getElementById('overview-availability').addEventListener('click',()=>openNetworkHistory('gazprom','availability'));
    document.getElementById('open-region-ranking').addEventListener('click', () => { regionQuery = ''; regionMode = 'summary'; document.getElementById('region-filter').value = ''; renderRegions(); showView('regions'); });
    document.querySelectorAll('[data-fuel]').forEach(button => button.addEventListener('click', () => { networkFuel = button.dataset.fuel; stationFuel = networkFuel; if (activeView === 'overview') regionFuel = networkFuel; renderNetworks(); renderRegions(); writeRoute(true); }));
    document.querySelectorAll('[data-region-fuel]').forEach(button => button.addEventListener('click', () => { regionFuel = button.dataset.regionFuel; if (activeView === 'overview') { networkFuel = regionFuel; stationFuel = networkFuel; renderNetworks(); } renderRegions(); writeRoute(true); }));
    document.getElementById('overview-region-filter').addEventListener('input',event=>{regionQuery=event.target.value;document.getElementById('region-filter').value=regionQuery;renderRegions();writeRoute(true);});
    document.getElementById('region-filter').addEventListener('input', event => { regionQuery = event.target.value; renderRegions(); });
    document.getElementById('region-sort').addEventListener('change', event => { regionSort = event.target.value; renderRegions(); });
    document.getElementById('station-filter').addEventListener('input', event => { stationQuery = event.target.value; stationLimit = 50; renderStations(); });
    document.getElementById('station-network-filter').addEventListener('change', event => { activeNetwork = event.target.value; stationLimit = 50; renderStations(); });
    document.getElementById('station-status').addEventListener('change', event => { stationStatus = event.target.value; stationLimit = 50; renderStations(); writeRoute(true); });
    document.getElementById('station-status-fuel').addEventListener('change', event => { stationStatusFuel = event.target.value; stationLimit = 50; renderStations(); writeRoute(true); });
    document.getElementById('clear-station-filter').addEventListener('click', () => { activeNetwork = ''; stationQuery = ''; stationStatus = ''; stationLimit = 50; document.getElementById('station-filter').value = ''; document.getElementById('station-status').value = ''; document.getElementById('station-network-filter').value = ''; renderStations(); writeRoute(true); });
    document.getElementById('load-more-stations').addEventListener('click', () => { stationLimit += 50; renderStations(); writeRoute(true); });
    document.getElementById('download-stations').addEventListener('click', () => downloadCsv([
      ['Сеть', 'АЗС', 'Адрес', 'Город', 'АИ-92, ₽/л', 'АИ-95, ₽/л', 'ДТ, ₽/л', 'Дата цены', ...(stationStatus ? [`Наличие · ${labels[stationStatusFuel]}`, 'Дата наличия'] : [])],
      ...filteredStations().map(station => [station.network, publicStationName(station), station.address, station.city,
        station.prices.ai_92, station.prices.ai_95, station.prices.diesel, station.observedAt,
        ...(stationStatus ? [availabilityLabels[stationListStatus(station).status], stationListStatus(station).observedAt] : [])]),
    ], 'fueltrack-station-prices.csv'));
    for (const network of data.networks) {
      const option = document.createElement('option');
      option.value = network.key;
      option.textContent = network.name;
      document.getElementById('station-network-filter').append(option);
    }
    document.querySelector('#stations .lede').textContent = `В нашем списке — ${formatCount(data.meta.stationCount)} АЗС. Ищите по сети, городу, адресу или номеру АЗС.`;
    document.getElementById('stations-date').textContent = `Данные обновлены по ${formatDate(data.meta.networkDate)}`;
    renderDataCoverageCopy();
    renderFreshnessCopy();
    renderNetworks();
    renderRegions();
    renderStations();
    const initialRoute = readRoute(window.location.href);
    restoreRoute(initialRoute,window.history.state || {}).then(restored=>{if(restored)writeRoute(true);});
    initObservationDates();
