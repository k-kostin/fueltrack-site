/* Optional generation-locked station-price comparisons. No source calls. */
(function(global){
  'use strict';
  const csv = typeof module !== 'undefined' && module.exports
    ? require('./fueltrack-csv.js') : global.FuelTrackCsv;
  const fuels=['ai_92','ai_95','diesel'], labels={ai_92:'АИ-92',ai_95:'АИ-95',diesel:'ДТ'};
  const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);
  const integer=v=>Number.isSafeInteger(v) && v>0;
  const day=v=>typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v+'T00:00:00Z')) && new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cache=new Map(), mounts=new WeakMap();
  function validPayload(p,g,scope){
    if(!/^[a-f0-9]{32}$/.test(g) || !object(p) || p.schemaVersion!=='1.0' || p.siteGeneration!==g || p.scope!==scope || (scope!=='latest' && !day(scope)) || p.basis!=='station_prices_current_coordinate_mapping_not_catalogue_replay' || !Array.isArray(p.networks) || !p.networks.every(n=>typeof n==='string' && /^[a-z][a-z0-9_]*$/.test(n)) || new Set(p.networks).size!==p.networks.length || !Array.isArray(p.rows) || !object(p.mapping))return false;
    if(!Object.entries(p.mapping).every(([n,m])=>p.networks.includes(n) && object(m) && m.method==='coordinate_polygon_v1'))return false;
    const seen=new Set(),identities=new Map(),captures=new Map();
    return p.rows.every(r=>{
      if(!object(r))return false;
      const key=JSON.stringify([r.regionId,r.network,r.fuel]);
      if(seen.has(key))return false;seen.add(key);
      if(!Object.hasOwn(p.mapping,r.network))return false;
      if(identities.has(r.regionId) && identities.get(r.regionId)!==r.regionName)return false;identities.set(r.regionId,r.regionName);
      const group=JSON.stringify([r.network,r.fuel]),capture=JSON.stringify([r.date,r.rawFuel,r.snapshotAt,r.source]);
      if(captures.has(group) && captures.get(group)!==capture)return false;captures.set(group,capture);
      return (r.regionId===null || integer(r.regionId)) && typeof r.regionName==='string' && r.regionName.trim() && p.networks.includes(r.network) && fuels.includes(r.fuel) && integer(r.stations) && day(r.date) && (scope==='latest' || scope===r.date) && ['mean','median','min','max'].every(k=>typeof r[k]==='number' && Number.isFinite(r[k]) && r[k]>0) && r.min<=r.mean && r.mean<=r.max && r.min<=r.median && r.median<=r.max && ['source','rawFuel','snapshotAt'].every(k=>typeof r[k]==='string');
    });
  }
  const money=v=>v.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
  const dateLabel=v=>new Date(v+'T00:00:00Z').toLocaleDateString('ru-RU',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
  function filteredRows(p,state){return p.rows.filter(r=>r.fuel===state.fuel && (!state.network || r.network===state.network) && r.regionName.toLocaleLowerCase('ru').includes(state.query.trim().toLocaleLowerCase('ru')));}
  function regions(rows){
    const priority={77:0,50:1,78:2};
    const name=value=>value.toLocaleLowerCase('ru').replace(/^республика\s+/u,'').replaceAll('ё','е');
    return [...new Map(rows.map(r=>[r.regionId,{id:r.regionId,name:r.regionName}])).values()].sort((a,b)=>(priority[a.id]??3)-(priority[b.id]??3) || (a.id===null)-(b.id===null) || name(a.name).localeCompare(name(b.name),'ru'));
  }
  function tableMarkup(p,state,names){
    const rows=filteredRows(p,state), networks=state.network?[state.network]:p.networks;
    if(!rows.length)return '<p>По выбранным условиям цен нет. Попробуйте изменить регион, сеть или топливо.</p>';
    const cells=new Map(rows.map(r=>[JSON.stringify([r.regionId,r.network]),r]));
    const groups=regions(rows),caption=`${state.measure==='median'?'Медиана':'Средняя'} · ${escape(labels[state.fuel])}, ₽/л`;
    const observation=(r,newest)=>{
      const date=`<time datetime="${escape(r.date)}">${escape(r.date.split('-').reverse().join('.'))}</time>`;
      const sample=r.stations===1?'Только 1 АЗС':`${r.stations.toLocaleString('ru-RU')} АЗС`;
      const lag=(Date.parse(newest+'T00:00:00Z')-Date.parse(r.date+'T00:00:00Z'))/86400000;
      return `<strong>${money(r[state.measure])} ₽</strong><span>${sample} · ${date}</span>${lag?`<span class="ft-cross-earlier">На ${lag} дн. раньше</span>`:''}`;
    };
    const rendered=groups.map(region=>{
      const observations=networks.map(n=>cells.get(JSON.stringify([region.id,n])));
      const newest=observations.reduce((day,r)=>r?.date>day?r.date:day,'');
      const missing=[], table=[], cards=[];
      observations.forEach((r,i)=>{
        const label=escape(names[networks[i]]||networks[i]);
        if(!r){missing.push(label);table.push('<td><span>Нет данных</span></td>');return;}
        const details=observation(r,newest);
        table.push(`<td>${details}</td>`);
        cards.push(`<div><dt>${label}</dt><dd>${details}</dd></div>`);
      });
      const note=!state.network && missing.length?`<p class="ft-cross-missing">Нет сопоставимых цен: ${missing.join(', ')}</p>`:'';
      return {table:`<tr><th scope="row">${escape(region.name)}</th>${table.join('')}</tr>`,
        card:`<section><h3>${escape(region.name)}</h3><dl>${cards.join('')}</dl>${note}</section>`};
    });
    const wide=`<div class="ft-cross-scroll" role="region" tabindex="0" aria-label="Цены по регионам и сетям"><table class="ft-price-matrix"><caption>${caption}</caption><thead><tr><th scope="col">Регион</th>${networks.map(n=>`<th scope="col">${escape(names[n]||n)}</th>`).join('')}</tr></thead><tbody>${rendered.map(r=>r.table).join('')}</tbody></table></div>`;
    const compact=`<div class="ft-cross-compact"><p>${caption}</p>${rendered.map(r=>r.card).join('')}</div>`;
    return `<div class="ft-cross-results">${wide}${compact}</div>`;
  }
  function csvRows(p,state,names){
    const headers=['Регион','Код региона','Сеть','Топливо','Средняя, ₽/л','Медиана, ₽/л','Минимум, ₽/л','Максимум, ₽/л','АЗС с ценами','Дата','Топливо источника','Источник','Время снимка','География'];
    const values=filteredRows(p,state).map(r=>[r.regionName,r.regionId,names[r.network]||r.network,labels[r.fuel],r.mean,r.median,r.min,r.max,r.stations,r.date,r.rawFuel,r.source,r.snapshotAt,p.basis]);
    return [headers,...values];
  }
  const csvText = (p,state,names) => csv.csvText(csvRows(p,state,names));
  async function mount(container,options){
    const token={};mounts.set(container,token);
    const state={fuel:fuels.includes(options.fuel)?options.fuel:'ai_92',measure:options.measure==='median'?'median':'mean',network:options.network||'',query:String(options.query||'').slice(0,300)};
    const scope=options.date||'latest', g=options.generation;
    if(!/^[a-f0-9]{32}$/.test(g) || (scope!=='latest' && !day(scope))){container.textContent='Недопустимый срез.';return;}
    container.textContent='Загружаем сравнение цен…';
    const path=`region-network-prices/generations/${g}/${scope==='latest'?'latest.json':`days/${scope}.json`}`;
    try{
      if(!cache.has(path))cache.set(path,global.fetch(path).then(r=>{if(!r.ok)throw Error('HTTP');return r.json();}).then(p=>{if(!validPayload(p,g,scope))throw Error('schema');return p;}).catch(e=>{cache.delete(path);throw e;}));
      const p=await cache.get(path);if(mounts.get(container)!==token || !container.isConnected)return;
      if(!p.networks.includes(state.network))state.network='';
      const names=options.names||{};
      container.innerHTML=`<p class="ft-cross-intro">Цены по АЗС нашего списка.</p>
        <div class="ft-cross-controls"><label for="cross-fuel">Топливо<select id="cross-fuel">${fuels.map(f=>`<option value="${f}" ${f===state.fuel?'selected':''}>${labels[f]}</option>`).join('')}</select></label><label for="cross-measure">Показатель<select id="cross-measure"><option value="mean" ${state.measure==='mean'?'selected':''}>Средняя</option><option value="median" ${state.measure==='median'?'selected':''}>Медиана</option></select></label><label for="cross-network">Сети<select id="cross-network"><option value="">Все сети</option>${p.networks.map(n=>`<option value="${escape(n)}" ${n===state.network?'selected':''}>${escape(names[n]||n)}</option>`).join('')}</select></label><label for="cross-query">Найти регион<input id="cross-query" type="search" maxlength="300" value="${escape(state.query)}" autocomplete="off"></label></div>
        <p data-cross-count role="status"></p><div data-cross-result></div><button type="button" class="availability-action" data-cross-csv>Скачать сравнение CSV</button>
        <details><summary>Как рассчитано сравнение</summary><p>Берём одну цену на АЗС для обычного сорта топлива, без фирменных сортов. Показываем результаты, если цены по АЗС согласуются со средним по сети. Регион определяется по координатам АЗС; для архива используется та же текущая привязка. «Нет данных» — нет сопоставимой цены, а не нулевая цена или отсутствие топлива. Дату сравниваем с самым поздним наблюдением среди показанных сетей в том же регионе. «Региональные сводки» используют отдельные данные RussiaBase.</p></details>`;
      const draw=()=>{container.querySelector('[data-cross-result]').innerHTML=tableMarkup(p,state,names);container.querySelector('[data-cross-count]').textContent=`Регионов: ${regions(filteredRows(p,state)).length}${scope==='latest'?'':` · ${dateLabel(scope)}`}`;container.querySelector('[data-cross-csv]').disabled=!filteredRows(p,state).length;};
      for(const [id,key] of [['cross-fuel','fuel'],['cross-measure','measure'],['cross-network','network'],['cross-query','query']])container.querySelector('#'+id).addEventListener(key==='query'?'input':'change',e=>{state[key]=e.target.value;draw();options.onChange?.({...state});});
      container.querySelector('[data-cross-csv]').onclick=()=>csv.downloadCsv(csvRows(p,state,names),`fueltrack-region-network-${state.fuel}-${scope}.csv`);
      draw();
    }catch(_){if(mounts.get(container)!==token || !container.isConnected)return;container.innerHTML='<p role="status">Сравнение по регионам и сетям не подготовлено или не удалось загрузить. Другие цены и история доступны отдельно.</p><button type="button" class="availability-action">Повторить загрузку сравнения</button>';container.querySelector('button').onclick=()=>mount(container,options);}
  }
  const api={validPayload,filteredRows,regions,tableMarkup,csvText,mount};
  if(typeof module!=='undefined' && module.exports)module.exports=api;
  global.FuelTrackRegionNetwork=api;
})(typeof window==='undefined'?globalThis:window);
