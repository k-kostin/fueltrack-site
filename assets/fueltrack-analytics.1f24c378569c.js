/* Optional, generation-locked analytical views. No source calls on render. */
(function (global) {
  'use strict';
  const cache = new Map();
  const layoutObservers = new WeakMap();
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = n => n == null ? 'Нет данных' : Number(n).toLocaleString('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2});
  const day = s => new Date(s + 'T12:00:00').toLocaleDateString('ru-RU', {day:'numeric', month:'long', year:'numeric'}).replace(/\s*г\.$/,'');
  const integer = n => Number.isInteger(n) && n >= 0;
  const identifier = s => typeof s === 'string' && /^[a-zA-Z0-9_-]+$/.test(s);
  const isObject = o => o && typeof o === 'object' && !Array.isArray(o);

  function validPayload(p, generation, network) {
    if (isObject(p) && Object.hasOwn(p,'premiumDistributions')) {
      const {premiumDistributions,...base}=p;
      if (!validPayload({...base,distributions:premiumDistributions},generation,network)) return false;
    }
    if (!isObject(p) || !identifier(generation) || !identifier(network) || !['1.0','1.1'].includes(p.schemaVersion) || p.siteGeneration !== generation || p.network !== network || !isObject(p.distributions)) return false;
    for (const [fuel, series] of Object.entries(p.distributions)) {
      if (!['ai_92','ai_95','diesel'].includes(fuel) || !Array.isArray(series?.points)) return false;
      let previous = '';
      for (const point of series.points) {
        if (!isObject(point) || !['date','snapshotAt','rawFuel','status','reason','stations','mean','min','q1','median','q3','max','seriesSegment','segmentBreak','segmentReason','histogram'].every(k => Object.hasOwn(point,k))) return false;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(point.date) || !Number.isFinite(Date.parse(point.date)) || new Date(point.date).toISOString().slice(0,10) !== point.date || point.date <= previous || typeof point.rawFuel !== 'string' || typeof point.segmentBreak !== 'boolean') return false;
        previous = point.date;
        if (['snapshotAt','seriesSegment','segmentReason','reason'].some(k => point[k] !== null && typeof point[k] !== 'string')) return false;
        if (point.status === 'unavailable') {
          if (['histogram','stations','min','q1','median','q3','max'].some(k => point[k] !== null) || (point.mean !== null && !Number.isFinite(point.mean))) return false;
          continue;
        }
        const values = ['min','q1','median','q3','max'].map(k => point[k]);
        if (point.status !== 'available' || !integer(point.stations) || point.stations < 1 || values.some((v,i) => !Number.isFinite(v) || (i && v < values[i-1])) || (network === 'lukoil' && point.seriesSegment === 'lukoil_alfa_v1' ? point.min <= 0 : point.min < 10 || point.max > 200) || !Number.isFinite(point.mean) || point.mean < point.min-1e-7 || point.mean > point.max+1e-7) return false;
        const h = point.histogram;
        const adaptive=p.schemaVersion==='1.1';
        const centAligned=n=>{
          if(!Number.isFinite(n))return false;
          const [coefficient,exponent='0']=String(n).toLowerCase().split('e');
          return (coefficient.split('.')[1]?.length||0)-Number(exponent)<=2;
        };
        if(adaptive && isObject(h) && (!centAligned(h.start)||!centAligned(h.width)||!Number.isFinite(h.start+h.width*(h.counts?.length||0))))return false;
        if (!isObject(h) || !Number.isFinite(h.start) || h.start<0 || !Number.isFinite(h.width) || h.width<.01 || (!adaptive && (!integer(h.start) || h.width!==1)) || !Array.isArray(h.counts) || !h.counts.length || h.counts.length > (adaptive || network === 'lukoil' && point.seriesSegment === 'lukoil_alfa_v1' ? 4096 : 191) || !h.counts.every(integer) || h.counts.reduce((a,b)=>a+b,0) !== point.stations || point.min < h.start || point.max >= histogramBoundary(h,h.counts.length)) return false;
        if(!h.counts[0] || !h.counts.at(-1) || point.min>=histogramBoundary(h,1) || point.max<histogramBoundary(h,h.counts.length-1))return false;
      }
    }
    return true;
  }

  function histogramBoundary(h, index) {
    // Authored 1/2/5 decimal steps have at most two fraction digits.
    return Math.round((h.start+index*h.width)*100)/100;
  }
  function histogramRows(point) {
    return point?.status === 'available' ? point.histogram.counts.map((n,i) => [histogramBoundary(point.histogram,i), histogramBoundary(point.histogram,i+1), n]) : [];
  }
  function histogramIndex(clientX, rect, chartWidth, bins) {
    return Math.max(0,Math.min(bins-1,Math.floor(((clientX-rect.left)/rect.width*chartWidth-55)/(chartWidth-80)*bins+1e-10)));
  }
  const distributionHeaders=['Дата','Время снимка','Топливо источника','Выборка','АЗС с ценами','Средняя, ₽/л','Минимум, ₽/л','Нижняя четверть, ₽/л','Медиана, ₽/л','Верхняя четверть, ₽/л','Максимум, ₽/л','Разрыв сравнения'];
  function distributionRows(points) {
    return points.map(p=>[p.date,p.snapshotAt,p.rawFuel,p.status==='available'?'Доступна':'Нет сопоставимой выборки',p.stations,p.mean,p.min,p.q1,p.median,p.q3,p.max,p.segmentBreak?'Да':'Нет']);
  }

  function observationLabel(value) {
    if (!value || !Number.isFinite(Date.parse(value))) return 'Нет даты наблюдения';
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) return day(value.slice(0,10));
    return new Date(value).toLocaleString('ru-RU', {timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}) + ' мск';
  }

  function snapshotCopy(value, distributionDate) {
    if (!value || !Number.isFinite(Date.parse(value))) return '';
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
      return value.slice(0,10) === distributionDate ? '' : 'Снимок: '+observationLabel(value)+'.';
    }
    const parts=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(value));
    const get=type=>parts.find(p=>p.type===type)?.value;
    const snapshotDay=`${get('year')}-${get('month')}-${get('day')}`;
    return snapshotDay===distributionDate
      ? `Снимок в ${get('hour')}:${get('minute')} мск.`
      : 'Снимок: '+observationLabel(value)+'.';
  }

  const intervalCopy = row => `от ${money(row[0])} до ${money(row[1])} ₽/л, не включая ${money(row[1])}`;

  function priceSpan(low, high) {
    if(low===high)return money(low);
    const label=money(low)===money(high)?n=>String(n).replace('.',','):money;
    return label(low)+' — '+label(high);
  }
  function summaryMarkup(point) {
    if (point?.status !== 'available') return '';
    return `<dl class="ft-analysis-summary"><div><dt>АЗС с ценами</dt><dd>${point.stations.toLocaleString('ru-RU')}</dd></div><div><dt>Медиана</dt><dd>${money(point.median)} ₽/л</dd></div><div><dt>Центральные 50% цен</dt><dd>${priceSpan(point.q1,point.q3)} ₽/л</dd></div></dl><p>Средняя ${money(point.mean)} ₽/л · полный диапазон ${priceSpan(point.min,point.max)} ₽/л.</p>`;
  }

  function segments(points) {
    const result = []; let current = [], previous = null;
    for (const p of points) {
      if (p.status !== 'available' || (previous && (p.segmentBreak || p.rawFuel !== previous.rawFuel || p.seriesSegment !== previous.seriesSegment || Date.parse(p.date)-Date.parse(previous.date) > 86400000))) {
        if (current.length) result.push(current);
        current = [];
      }
      if (p.status === 'available') current.push(p);
      previous = p.status === 'available' ? p : null;
    }
    if (current.length) result.push(current);
    return result;
  }

  function table(headers, rows, caption) {
    return `<div class="analytics-table-wrap"><table class="comparison-table"><caption class="visually-hidden">${escape(caption)}</caption><thead><tr>${headers.map(h=>`<th scope="col">${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((v,i)=>`<td data-label="${escape(headers[i])}">${escape(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  const {csvText, downloadCsv: csv} = typeof module !== "undefined" && module.exports
    ? require("./fueltrack-csv.js") : global.FuelTrackCsv;

  function histogramTicks(counts, plotWidth) {
    const end=counts.length, minGap=64, dx=plotWidth/end;
    const regular=[0,end];
    let peak=0, strength=[0,0];
    for(let i=1;i<end;i++){
      const a=counts[i-1], b=counts[i];
      const pair=[Math.min(a,b),Math.max(a,b)];
      if(pair[0]>strength[0] || pair[0]===strength[0] && pair[1]>strength[1]){
        peak=i; strength=pair;
      }
    }
    const fits=i=>regular.every(t=>Math.abs(t-i)*dx>=minGap);
    // Keep a useful boundary between populated bars, even near an end label.
    // Stagger it on its own row if it cannot share the regular label baseline.
    const staggered=peak>0 && !fits(peak);
    if(peak && !staggered)regular.push(peak);
    const divisions=Math.max(2,Math.floor(plotWidth/minGap));
    for(let i=1;i<divisions;i++){
      const tick=Math.round(end*i/divisions);
      if(tick!==peak && fits(tick))regular.push(tick);
    }
    return [...regular.map(index=>({index,lane:0})),...(staggered?[{index:peak,lane:1}]:[])]
      .sort((a,b)=>a.index-b.index);
  }

  function histogramMarkup(point, availableWidth=740) {
    const chartWidth=Math.max(320,Math.min(920,availableWidth||740)), plotWidth=chartWidth-80;
    const rows=histogramRows(point), max=Math.max(1,...rows.map(r=>r[2])), width=plotWidth/rows.length;
    const bars=rows.map((r,i)=>`<rect data-bin="${i}" x="${55+i*width}" y="${225-r[2]/max*175}" width="${Math.max(.5,width-1)}" height="${r[2]/max*175}" fill="#26863c"><title>${escape(`Интервал ${intervalCopy(r)} · ${r[2]} АЗС`)}</title></rect>`).join('');
    const ticks=histogramTicks(point.histogram.counts,plotWidth).map(({index:i,lane})=>{
      const x=55+i*width;
      return `<path d="M${x} 225v${lane?3:6}" stroke="#9ca7b0"/><text data-tick="${i}" x="${x}" y="${lane?238:254}" text-anchor="${i===0?'start':i===rows.length?'end':'middle'}">${histogramBoundary(point.histogram,i).toLocaleString('ru-RU',{maximumFractionDigits:2})}</text>`;
    }).join('');
    return `<div class="analytics-chart"><svg viewBox="0 0 ${chartWidth} 280" tabindex="0" role="img" aria-label="Распределение цен по АЗС. Стрелки влево и вправо — интервалы цен" data-histogram><text x="12" y="23">АЗС</text><text x="47" y="55" text-anchor="end">${max}</text><text x="47" y="230" text-anchor="end">0</text><path d="M55 45V225H${55+plotWidth}" fill="none" stroke="#9ca7b0"/>${bars}${ticks}<text x="${55+plotWidth}" y="273" text-anchor="end">Цена, ₽/л</text></svg><p class="histogram-caption">Интервал ${money(point.histogram.width)} ₽/л · ${point.stations.toLocaleString('ru-RU')} АЗС.</p><p class="analytics-readout" data-bin-readout aria-live="polite">Наведите на столбец или выберите интервал стрелками.</p></div>`;
  }

  function trendDomain(points) {
    const low=Math.min(...points.map(p=>p.q1)), high=Math.max(...points.map(p=>p.q3));
    return low===high?[low-.5,high+.5]:[low,high];
  }
  function trendMarkup(points) {
    const valid=points.filter(p=>p.status==='available');
    if (!valid.length) return '';
    const first=Date.parse(valid[0].date), last=Date.parse(valid.at(-1).date), [low,high]=trendDomain(valid);
    const x=p=>55+(Date.parse(p.date)-first)/Math.max(86400000,last-first)*660;
    const y=v=>220-(v-low)/(high-low)*160;
    const paths=segments(points).map(part=>{
      const band=[...part.map(p=>`${x(p)},${y(p.q1)}`),...part.slice().reverse().map(p=>`${x(p)},${y(p.q3)}`)].join(' ');
      return `<polygon points="${band}" fill="#d8e9dc"/><polyline points="${part.map(p=>`${x(p)},${y(p.median)}`).join(' ')}" fill="none" stroke="#26863c" stroke-width="2"/>`;
    }).join('');
    const dots=valid.map((p,i)=>`<circle data-point="${i}" cx="${x(p)}" cy="${y(p.median)}" r="3" fill="#26863c"><title>${escape(`${day(p.date)}: медиана ${money(p.median)} ₽/л; ${p.stations} АЗС`)}</title></circle>`).join('');
    return `<h3 class="distribution-trend-title">Как менялся разброс цен</h3><p>Линия — медиана, светлая полоса — центральные 50% цен. Число АЗС и состав выборки могут меняться.</p><div class="analytics-chart"><svg viewBox="0 0 740 275" role="img" tabindex="0" data-distribution-trend aria-label="История медианы и центральных 50% цен. Стрелки — даты, Enter — выбрать дату"><text x="12" y="23">₽/л</text><text x="47" y="64" text-anchor="end">${money(high)}</text><text x="47" y="225" text-anchor="end">${money(low)}</text><path d="M55 45V225H715" fill="none" stroke="#9ca7b0"/>${paths}${dots}<text x="55" y="257">${escape(day(valid[0].date))}</text><text x="715" y="257" text-anchor="end">${escape(day(valid.at(-1).date))}</text></svg><p class="analytics-readout" data-trend-readout aria-live="polite">Наведите на точку; нажмите, чтобы открыть распределение за эту дату.</p></div>`;
  }

  function mount(container, options) {
    layoutObservers.get(container)?.disconnect();
    const {generation,network,fuel}=options;
    let selectedDate=options.date && (!options.maxDate || options.date<=options.maxDate) ? options.date : options.maxDate || '', open=Boolean(options.open), version=0;
    const notify=()=>options.onChange?.({date:selectedDate,open});
    container.innerHTML=options.embedded
      ? '<section class="analytics-section"><div data-analytics-body></div></section>'
      : '<details class="quality-note analytics-section"><summary>Распределение цен по датам</summary><div data-analytics-body></div></details>';
    const disclosure=container.querySelector('details'), body=container.querySelector('[data-analytics-body]');
    async function load() {
      const token=++version;
      body.innerHTML='<p role="status">Загружаем распределение цен…</p>';
      const key=`${generation}/${network}`;
      try {
        if (!cache.has(key)) cache.set(key,fetch(`analytics/generations/${encodeURIComponent(generation)}/network/${encodeURIComponent(network)}.json`).then(response=>{if(!response.ok)throw Error('HTTP');return response.json();}).then(p=>{if(!validPayload(p,generation,network))throw Error('schema');return p;}).catch(e=>{cache.delete(key);throw e;}));
        const p=await cache.get(key);
        if(token!==version || !container.isConnected)return;
        render(p);
      } catch (_) {
        if(token!==version || !container.isConnected)return;
        options.onUnavailable?.();
        body.innerHTML='<p>Не удалось загрузить распределение. Цены и обычная история доступны отдельно.</p><button type="button" class="availability-action" data-analytics-retry>Попробовать снова</button>';
        body.querySelector('button').onclick=load;
      }
    }
    function render(payload) {
      layoutObservers.get(container)?.disconnect();
      const points=((options.premium ? payload.premiumDistributions : payload.distributions)?.[fuel]?.points || []).filter(point=>!options.maxDate || point.date<=options.maxDate);
      if(!points.length){body.innerHTML='<p>Распределение для этого топлива пока не подготовлено.</p>';options.onUnavailable?.();return;}
      options.onAvailable?.();
      if(!selectedDate)selectedDate=points.at(-1).date;
      const point=points.find(p=>p.date===selectedDate);
      const missing=point?.status!=='available';
      const histogramHtml=missing?'':histogramMarkup(point,body.clientWidth);
      const snap=snapshotCopy(point?.snapshotAt,selectedDate);
      const tableRows=distributionRows(points.slice().reverse()).map(row=>row.map((v,i)=>i===0?day(v):i===1?observationLabel(v):i>=5&&i<=10?money(v):v??'Нет данных'));
      body.innerHTML=`<label class="control-field analytics-date"><span class="control-label">Дата распределения</span><span class="select-shell"><select data-distribution-date>${!point?'<option value="">Выберите доступную дату</option>':''}${points.slice().reverse().map(p=>`<option value="${p.date}" ${p.date===selectedDate?'selected':''}>${escape(day(p.date))}${p.status==='available'?'':' — нет станционной выборки'}</option>`).join('')}</select></span></label>
        <div data-selected-distribution><p>${escape(options.networkName || network)} · ${escape(point?.rawFuel || options.fuelName || fuel)} · ${escape(day(selectedDate))}</p>${snap?`<p class="analysis-observed">${escape(snap)}</p>`:''}${missing?'<p>За выбранную дату нет сопоставимых цен отдельных АЗС. Другая дата не подставляется.</p>':`${summaryMarkup(point)}${histogramHtml}<details><summary>Интервалы цен и число АЗС</summary><p>Интервал начинается с цены «От» и не включает цену «До». Каждая АЗС учтена один раз; наличие топлива из цены не определяется.</p><button type="button" class="button-link" data-histogram-csv>Скачать интервалы CSV</button>${table(['От, ₽/л','До, ₽/л','АЗС'],histogramRows(point).map(r=>[money(r[0]),money(r[1]),r[2]]),'Все интервалы распределения')}</details>`}</div>
        ${trendMarkup(points)}<details><summary>Все даты и значения</summary><button type="button" class="button-link" data-distribution-csv>Скачать распределения CSV</button>${table(distributionHeaders,tableRows,'История распределения цен')}</details>`;
      body.querySelector('[data-distribution-date]').onchange=e=>{selectedDate=e.target.value;notify();render(payload);body.querySelector('[data-distribution-date]').focus({preventScroll:true});};
      body.querySelector('[data-distribution-csv]').onclick=()=>csv([['Сеть','Топливо',...distributionHeaders],...distributionRows(points.slice().reverse()).map(row=>[options.networkName||network,options.fuelName||fuel,...row])],`fueltrack-${network}-${fuel}-distributions.csv`);
      if(!missing){
        body.querySelector('[data-histogram-csv]').onclick=()=>csv([['Сеть','Топливо источника','Дата','Время снимка','От включительно, ₽/л','До не включительно, ₽/л','АЗС'],...histogramRows(point).map(r=>[options.networkName||network,point.rawFuel,point.date,point.snapshotAt,...r])],`fueltrack-${network}-${fuel}-${selectedDate}-histogram.csv`);
        wireHistogram(point);
      }
      wireTrend(points,payload);
    }
    function wireHistogram(point, selected=null) {
      const svg=body.querySelector('[data-histogram]'), rows=histogramRows(point);let index=selected??0;
      const show=i=>{index=Math.max(0,Math.min(rows.length-1,i));const r=rows[index];body.querySelector('[data-bin-readout]').textContent=`Выбранный интервал: ${intervalCopy(r)} · ${r[2]} АЗС`;svg.querySelectorAll('[data-bin]').forEach((bar,j)=>bar.setAttribute('fill',j===index?'#12232b':'#26863c'));};
      const chartWidth=Number(svg.getAttribute('viewBox').split(' ')[2]);
      svg.onpointermove=e=>show(histogramIndex(e.clientX,svg.getBoundingClientRect(),chartWidth,rows.length));
      svg.onfocus=()=>show(index);
      svg.onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();show(e.key==='Home'?0:e.key==='End'?rows.length-1:index+(e.key==='ArrowRight'?1:-1));}};
      if(typeof ResizeObserver!=='undefined') {
        const chart=svg.closest('.analytics-chart');
        const observer=new ResizeObserver(entries=>{
          if(!container.isConnected){observer.disconnect();return;}
          const width=Math.max(320,Math.min(920,entries[0].contentRect.width));
          if(Math.abs(width-chartWidth)<1)return;
          const focused=document.activeElement===svg;
          observer.disconnect();
          chart.outerHTML=histogramMarkup(point,width);
          wireHistogram(point,index);
          if(focused)body.querySelector('[data-histogram]').focus({preventScroll:true});
        });
        layoutObservers.set(container,observer);
        observer.observe(chart);
      }
      if(selected!==null)show(selected);
    }
    function wireTrend(points,payload) {
      const valid=points.filter(p=>p.status==='available'), svg=body.querySelector('[data-distribution-trend]');if(!svg)return;let index=Math.max(0,valid.findIndex(p=>p.date===selectedDate));
      const show=i=>{index=Math.max(0,Math.min(valid.length-1,i));const p=valid[index];body.querySelector('[data-trend-readout]').textContent=`${day(p.date)} · медиана ${money(p.median)} ₽/л · центральные 50%: ${priceSpan(p.q1,p.q3)} ₽/л · ${p.stations} АЗС`;svg.querySelectorAll('[data-point]').forEach((dot,j)=>dot.setAttribute('r',j===index?'6':'3'));};
      const choose=()=>{selectedDate=valid[index].date;notify();render(payload);body.querySelector('[data-distribution-date]').focus({preventScroll:true});};
      svg.onpointermove=e=>{const rect=svg.getBoundingClientRect(), x=(e.clientX-rect.left)/rect.width*740;let nearest=0,distance=Infinity;svg.querySelectorAll('[data-point]').forEach((dot,i)=>{const d=Math.abs(Number(dot.getAttribute('cx'))-x);if(d<distance){distance=d;nearest=i;}});show(nearest);};
      svg.onclick=choose;svg.onfocus=()=>show(index);
      svg.onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End','Enter',' '].includes(e.key)){e.preventDefault();if(e.key==='Enter'||e.key===' ')choose();else show(e.key==='Home'?0:e.key==='End'?valid.length-1:index+(e.key==='ArrowRight'?1:-1));}};
    }
    if (disclosure) {
      disclosure.addEventListener('toggle',()=>{open=disclosure.open;notify();if(open)load();else version++;});
      disclosure.open=open;
    } else {
      open=true;
      load();
    }
  }
  const api={validPayload,histogramRows,histogramMarkup,histogramIndex,histogramTicks,distributionRows,priceSpan,summaryMarkup,snapshotCopy,observationLabel,trendDomain,csvText,segments,mount};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  global.FuelTrackAnalytics=api;
})(typeof window==='undefined'?globalThis:window);
