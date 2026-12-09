// Cópia literal dos três <script> do "Comparador de melhoria PvE" (comparador.html, linhas 50–346),
// sem o catálogo window.PI_ESPECIES de 630 KB (linha 48). É o motor ORIGINAL: o teste
// tests/main/comparador-motor.test.ts roda este código e o do Hub (modulos/pokeidle-hub/comparador/motor.js)
// com os mesmos dados e confere o mesmo poder. Não edite: para atualizar, copie de novo do HTML.
// Poder PvE no nível, pela mesma fórmula do código público do jogo (shared/ginasios.mjs).
(() => {
 'use strict';
 const KEYS=['hp','atk','def','spAtk','spDef','speed'];
 const LEGENDARY=new Set([144,145,146,150,243,244,245,249,250,151,251,494,377,378,379,380,381,382,383,384,480,481,482,483,484,485,486,487,488,638,639,640,641,642,643,644,645,646,716,717,718,785,786,787,788,789,790,791,792,793,794,795,796,797,798,799,800,803,804,805,806,888,889,890,891,892,894,895,896,897,898,905,1001,1002,1003,1004,1007,1008,1009,1010,1014,1015,1016,1017,1020,1021,1022,1023,1024,385,386,489,490,491,492,493,647,648,649,719,720,721,801,802,807,808,809,893,1025]);
 const legendary=id=>LEGENDARY.has(id>=13000?id%1000:id>=3000&&id<4000?id-3000:id);
 const on=v=>v===true||v===1||v==='true';
 function calcular(p,e,price,currency){
  if(!p||!e||!Array.isArray(e.b)||e.b.length!==6||!e.b.every(Number.isFinite)||!Number.isInteger(p.level)||p.level<1||p.level>9999||!Number.isInteger(p.potencia)||p.potencia<1||p.potencia>5||!Number.isFinite(p.quality)||p.quality<.8||p.quality>1.8||!KEYS.every(k=>Number.isInteger(p.ivs?.[k])&&p.ivs[k]>=1&&p.ivs[k]<=32))return null;
  let refino=p.refino;
  if(typeof refino==='string'){try{refino=JSON.parse(refino);}catch{return null;}}
  const multiplier=[1,1.05,1.1,1.25,2][p.potencia-1]*(on(p.shiny)?3:1)*(legendary(e.id)?4:1),stats={};
  for(const [i,k]of KEYS.entries()){
   const refine=k==='speed'?0:Math.max(0,Math.min(9999,Math.floor(Number(refino?.[k])||0)));
   stats[k]=Math.round((e.b[i]+refine+2*p.ivs[k])*(p.level/100)*Math.pow(p.quality,k==='hp'||k==='speed'?.95:.8)*multiplier);
  }
  const basic={name:'Investida',power:30,cooldownMs:2000,category:'PHYSICAL'};
  const moves=(e.m||[]).filter(m=>(m[5]??1)<=p.level).map(m=>({name:m[0],type:m[1],category:m[2]===1?'SPECIAL':'PHYSICAL',power:m[3],cooldownMs:m[4]}));
  if(p.tmElemental)moves.push({name:'TM '+p.tmElemental,type:p.tmElemental,category:'SPECIAL',power:2800,cooldownMs:60000});
  let move=basic,best=-1;
  for(const g of moves){const special=g.category==='SPECIAL',attack=special?stats.spAtk:stats.atk,defense=special?stats.spDef:stats.def,stab=e.t.includes(g.type)?1.5:1;
   const score=(((2*p.level/5+2)*(g.power??0)*(attack/Math.max(1,defense)))/50+2)*stab;
   if(score>best){best=score;move=g;}
  }
  const dps=((2*p.level/5+2)*(move.power??30)*Math.max(stats.atk,stats.spAtk))/50/(Math.max(400,move.cooldownMs??2000)/1000);
  const combatHP=Math.max(24,Math.round(stats.hp*12));
  const power=Math.max(1,Math.round(dps*combatHP*((stats.def+stats.spDef)/2)/1e7));
  return {power,perGem:currency==='orb'&&Number.isFinite(price)&&price>0?power/price:null,stats,combatHP,move:move.name};
 }
 function normalizar(p,e,price,currency){
  const current=calcular(p,e,price,currency);if(!current)return null;
  const normalized=p.level===100?current:calcular({...p,level:100},e,price,currency);
  return {...normalized,referenceLevel:100,currentPower:current.power,currentLevel:p.level,currentMove:current.move};
 }
 window.PokeIdlePvePower={calcular,normalizar};
})();
(()=>{
'use strict';
const COMPARE_STATS=['hp','atk','def','spAtk','spDef','speed'];
const speciesById=new Map(globalThis.PI_ESPECIES.map(species=>[species.id,species]));
const sideCache=new Map();
function cachedSide(raw,level){const key=JSON.stringify([raw,level]);if(sideCache.has(key))return sideCache.get(key);const side=compareSide(raw,level);sideCache.set(key,side);if(sideCache.size>200)sideCache.delete(sideCache.keys().next().value);return side;}
function compareSide(raw,targetLevel){
  if(!raw||!Number.isInteger(Number(raw.speciesId))||Number(raw.speciesId)<1)throw Error('Espécie não identificada.');
  const species=speciesById.get(Number(raw.speciesId));if(!species||!Array.isArray(species.b)||species.b.length!==6)throw Error('Base da espécie não está no catálogo.');
  if(!Number.isInteger(Number(raw.potency))||Number(raw.potency)<1||Number(raw.potency)>5)throw Error('Potência ausente ou inválida.');
  if(!Number.isFinite(Number(raw.quality))||Number(raw.quality)<.8||Number(raw.quality)>1.8)throw Error('Qualidade ausente ou inválida.');
  if(typeof raw.shiny!=='boolean')throw Error('Estado shiny não identificado.');
  if(!raw.ivs||!COMPARE_STATS.every(k=>Number.isInteger(Number(raw.ivs[k]))&&Number(raw.ivs[k])>=1&&Number(raw.ivs[k])<=32))throw Error('Os seis IVs individuais não foram recebidos.');
  const refino={};for(const k of COMPARE_STATS){const n=Number(raw.refino?.[k]??0);if(!Number.isFinite(n)||n<0||n>9999)throw Error('Refino inválido.');refino[k]=Math.floor(n);}
  const input={level:targetLevel,potencia:Number(raw.potency),quality:Number(raw.quality),shiny:raw.shiny,ivs:Object.fromEntries(COMPARE_STATS.map(k=>[k,Number(raw.ivs[k])])),refino,tmElemental:typeof raw.tmElemental==='string'?raw.tmElemental:null};
  const result=PokeIdlePvePower.calcular(input,species,0,'gold');if(!result)throw Error('Não foi possível projetar os stats.');
  const baseSpeed=Number(species.b[5])||0,potential=Math.min(7,baseSpeed<=120?baseSpeed/20:6+(baseSpeed-120)/40),cooldownDiscountPct=potential*(input.ivs.speed/32);
  const powerWithMoveCooldown=Math.round(result.power/(1-cooldownDiscountPct/100));
  const maximum=PokeIdlePvePower.calcular({...input,potencia:2,quality:1.8,ivs:Object.fromEntries(COMPARE_STATS.map(k=>[k,32]))},species,0,'gold');
  const moves=(species.m||[]).map(m=>({name:String(m[0]),type:String(m[1]),category:m[2]===1?'SPECIAL':'PHYSICAL',power:Number(m[3])||0,baseCooldownMs:Number(m[4])||0,cooldownMs:Math.round((Number(m[4])||0)*(1-cooldownDiscountPct/100))}));
  const [hp,atk,def,spAtk,spDef,speed]=species.b;
  const ivTotal=Object.values(input.ivs).reduce((sum,value)=>sum+value,0),totalStats=COMPARE_STATS.reduce((sum,key)=>sum+(Number(result.stats[key])||0),0);
  const optionalNumber=(...values)=>{for(const value of values){const n=Number(value);if(value!=null&&value!==''&&Number.isFinite(n))return n;}return null;};
  const note=optionalNumber(raw.note,raw.nota);
  return {name:String(raw.displayName||raw.name||species.n),speciesId:species.id,spriteId:Number(species.spriteId)||species.id,level:targetLevel,types:Array.isArray(species.t)?species.t:[],baseStats:{hp,atk,def,spAtk,spDef,speed},refino,stats:result.stats,maxStats:maximum?.stats||result.stats,totalStats,ivTotal,combatHP:result.combatHP,power:result.power,powerWithMoveCooldown,bestMove:result.move,cooldownDiscountPct,baseSpeed,ivs:input.ivs,potency:input.potencia,quality:input.quality,shiny:input.shiny,legendary:species.id>=13000?true:!!species.legendary,note,noteGrade:typeof raw.noteGrade==='string'?raw.noteGrade:(typeof raw.notaLabel==='string'?raw.notaLabel:null),officialPowerPve:optionalNumber(raw.powerPve,raw.poderPve,raw.poder,raw.power),officialPowerPvp:optionalNumber(raw.powerPvp,raw.poderPvp,raw.poderPVP),rank:optionalNumber(raw.rank,raw.ranking),moves};
}
function comparePokemonAtLevel(message){
  const level=Number(message.level);if(!Number.isInteger(level)||level<1||level>9999)throw Error('Escolha um nível entre 1 e 9.999.');
  let mine,shop;
  try{mine=cachedSide(message.mine,level);}catch(error){throw Error('Seu Pokémon: '+error.message);}
  try{shop=cachedSide(message.shop,level);}catch(error){throw Error('Pokémon da loja: '+error.message);}
  return {ok:true,level,mine,shop,powerDeltaPct:mine.powerWithMoveCooldown>0?(shop.powerWithMoveCooldown/mine.powerWithMoveCooldown-1)*100:null};
}

globalThis.PokeIdleComparator={compare:comparePokemonAtLevel};
})();
(() => {
  'use strict';
  const keys = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
  const labels = [['HP', 'hp'], ['ATK', 'atk'], ['DEF', 'def'], ['SP.ATK', 'spAtk'], ['SP.DEF', 'spDef'], ['SPD', 'speed']];
  const aliases = { hp: 'hp', atk: 'atk', attack: 'atk', def: 'def', defense: 'def', spatk: 'spAtk', spattack: 'spAtk', spdef: 'spDef', spdefense: 'spDef', speed: 'speed', spd: 'speed' };
  const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const fmt = value => Number(value).toLocaleString('pt-BR');
  function number(value, decimal = false) {
    if (value == null || value === '') return null;
    let s = String(value).trim().replace(/\s/g, '').replace(/[^\d,.-]/g, '');
    if (!s) return null;
    if (decimal) {
      if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(',', '.');
    } else {
      s = s.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
    }
    const result = Number(s);
    return Number.isFinite(result) ? result : null;
  }
  function speciesIdFor(name, id) {
    if (Number.isInteger(Number(id)) && globalThis.PI_ESPECIES.some(species => species.id === Number(id))) return Number(id);
    const found = globalThis.PI_ESPECIES.find(species => norm(species.n) === norm(name));
    return found?.id ?? null;
  }
  function normalizeObject(raw) {
    if (raw.ficha && typeof raw.ficha === 'object') raw = raw.ficha;
    const ivRaw = raw.ivs || raw.IVs || raw.iv;
    let ivs = {};
    if (Array.isArray(ivRaw)) keys.forEach((key, i) => { ivs[key] = number(ivRaw[i]); });
    else if (ivRaw && typeof ivRaw === 'object') {
      for (const [key, value] of Object.entries(ivRaw)) { const mapped = aliases[norm(key)]; if (mapped) ivs[mapped] = number(value); }
    }
    const speciesName = String(raw.speciesName || raw.species || raw.especie || raw.nome || raw.name || '').trim();
    const id = raw.speciesId ?? raw.especieId ?? raw.pokeId;
    const speciesMatch = speciesName.match(/#\s*(\d+)/);
    const speciesId = speciesIdFor(speciesName.replace(/\s*\(#\d+\).*/, '').split(/[—–-]/)[0].trim(), id ?? speciesMatch?.[1]);
    const potencyRaw = raw.potency ?? raw.potencia;
    const potencyMatch = String(potencyRaw ?? '').match(/[1-5]/);
    const tm = typeof raw.tmElemental === 'string' ? raw.tmElemental : typeof raw.tm?.elemental === 'string' ? raw.tm.elemental : null;
    return {
      name: String(raw.displayName || raw.apelido || raw.nickname || speciesName.replace(/\s*\(#\d+\).*/, '').split(/[—–-]/)[0].trim() || 'Pokémon'),
      speciesId,
      level: number(raw.level ?? raw.nivel),
      potency: number(potencyRaw) ?? (potencyMatch ? Number(potencyMatch[0]) : null),
      quality: number(raw.quality ?? raw.qualidade, true),
      shiny: typeof raw.shiny === 'boolean' ? raw.shiny : /^(sim|yes|true|1)$/i.test(String(raw.shiny ?? '')) ? true : /^(não|nao|no|false|0)$/i.test(String(raw.shiny ?? '')) ? false : null,
      ivs,
      refino: raw.refino && typeof raw.refino === 'object' ? raw.refino : raw.refinoActual && typeof raw.refinoActual === 'object' ? raw.refinoActual : {},
      tmElemental: tm
    };
  }
  function parseFicha(text) {
    const source = String(text || '').replace(/^```(?:markdown|md|text|json)?\s*$/gim, '').replace(/^\s*>\s?/gm, '').trim();
    if (!source) throw Error('Cole uma ficha antes de comparar.');
    try { return normalizeObject(JSON.parse(source)); } catch (error) { if (error instanceof SyntaxError) {} else throw error; }
    const parsed = { name: '', speciesId: null, level: null, potency: null, quality: null, shiny: null, ivs: {}, refino: {}, tmElemental: null };
    const lines = source.split(/\r?\n/);
    let inCalculationNotes = false;
    let ivColumn = null;
    let refinoColumn = null;
    for (const line of lines) {
      const s = line.trim().replace(/^```.*$/, '').replace(/^\s*>\s?/, '').replace(/^[-*•−–—]\s*/, '').trim();
      if (!s) continue;
      const heading = s.match(/^#+\s*(.*)$/);
      if (heading && norm(heading[1]).startsWith('comoojogocalcula')) {
        inCalculationNotes = true;
        continue;
      }
      if (inCalculationNotes) continue;
      if (heading && !parsed.name) parsed.name = heading[1].split(/\s+[—–-]\s+(?=ficha\b)/i)[0].trim();

      const field = s.match(/^([^:|]+?)\s*:\s*(.*)$/);
      if (field) {
        const key = norm(field[1]), value = field[2].trim();
        if (key === 'especie' || key === 'species') {
          const idMatch = value.match(/#\s*(\d+)/);
          const cleanName = value.replace(/\s*\(#\s*\d+\)/, '').split(/\s+[—–-]\s+/)[0].trim();
          parsed.name = cleanName || parsed.name;
          if (idMatch) parsed.speciesId = Number(idMatch[1]);
        } else if (key === 'nivel' || key === 'level' || key === 'lvl') parsed.level = number(value.match(/[\d.,]+/)?.[0]);
        else if (key === 'potencia' || key === 'potency') {
          const potencyMatch = value.match(/^\s*(?:P\s*)?([1-5])(?:\s|$|\()/i);
          if (potencyMatch) parsed.potency = Number(potencyMatch[1]);
        }
        else if (key === 'qualidade' || key === 'quality' || key === 'q') parsed.quality = number(value.match(/[\d.,]+/)?.[0], true);
        else if (key === 'shiny') {
          const answer = norm(value.trim().split(/\s+/)[0].replace(/[.,;!?]+$/, ''));
          if (['sim', 'yes', 'true', '1'].includes(answer)) parsed.shiny = true;
          else if (['nao', 'no', 'false', '0'].includes(answer)) parsed.shiny = false;
        } else if (key === 'tmelemental' || key === 'tm') parsed.tmElemental = value.split(/[,(]/)[0].trim() || null;
        else if (key === 'refino' || key === 'refinamento') {
          for (const item of value.split(/[;,]/)) { const r = item.match(/([A-Za-z. ]+)\s*\+\s*(\d+)/); if (r) { const stat = aliases[norm(r[1])]; if (stat) parsed.refino[stat] = Number(r[2]); } }
        }
      }
      if (s.startsWith('|')) {
        const cells = s.split('|').map(cell => cell.trim()).filter(Boolean);
        const firstCell = norm(cells[0] || '');
        if (firstCell === 'stat' || firstCell === 'atributo') {
          ivColumn = cells.findIndex(cell => /^iv/.test(norm(cell)) && !norm(cell).includes('total'));
          refinoColumn = cells.findIndex(cell => /^(?:refino|refinamento)\b/i.test(norm(cell)));
          if (ivColumn < 0) ivColumn = 2; // Compatível com fichas antigas, sem coluna de refino.
          continue;
        }
        if (cells.length >= 3 && !/^[-:]+$/.test(cells[0]) && !/^total$/i.test(cells[0])) {
          const key = aliases[norm(cells[0])];
          if (key) {
            const iv = number(cells[ivColumn ?? 2]);
            if (Number.isInteger(iv)) parsed.ivs[key] = iv;
            if (refinoColumn >= 0) {
              const refinement = number(cells[refinoColumn]);
              if (Number.isInteger(refinement) && refinement >= 0) parsed.refino[key] = refinement;
            }
          }
        }
      }
      const ivLine = s.match(/^(?:IV\s+)?(HP|ATK|DEF|SP\.?\s*ATK|SP\.?\s*DEF|SPD)\s*[:=]\s*(\d+)/i);
      if (ivLine) { const stat = aliases[norm(ivLine[1])], iv = s.match(/\bIV\s*[:=]?\s*(\d+)/i); if (stat && iv) parsed.ivs[stat] = Number(iv[1]); }
    }
    parsed.name = parsed.name.replace(/^#+\s*/, '').replace(/\s+—\s*ficha\b.*$/i, '').trim();
    parsed.speciesId = speciesIdFor(parsed.name, parsed.speciesId);
    return parsed;
  }
  function validate(p, label) {
    const missing = [];
    if (!p.speciesId) missing.push('espécie reconhecida');
    if (!Number.isInteger(p.level) || p.level < 1 || p.level > 9999) missing.push('nível');
    if (!Number.isInteger(p.potency) || p.potency < 1 || p.potency > 5) missing.push('potência P1–P5');
    if (!Number.isFinite(p.quality) || p.quality < .8 || p.quality > 1.8) missing.push('qualidade entre 0,8 e 1,8');
    if (typeof p.shiny !== 'boolean') missing.push('Shiny: sim/não');
    const absent = keys.filter(key => !Number.isInteger(p.ivs[key]) || p.ivs[key] < 1 || p.ivs[key] > 32);
    if (absent.length) missing.push(`IVs individuais: ${absent.map(key => labels.find(x => x[1] === key)[0]).join(', ')}`);
    if (missing.length) throw Error(`${label}: faltam ${missing.join('; ')}.`);
  }
  function e(value) { return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }
  function spriteUrl(side, shiny = side.shiny) { return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${shiny ? 'shiny/' : ''}${side.spriteId}.png`; }
  function sideMarkup(side, tag, result, pct) {
    const label = tag === 'a' ? 'Pokémon A' : 'Pokémon B';
    const stats = labels.map(([name, key]) => {
      const val = Number(side.stats[key]) || 0;
      const other = Number((tag === 'a' ? result.shop : result.mine).stats[key]) || 0;
      const better = val > other;
      const width = Math.max(val, other) ? Math.max(4, val / Math.max(val, other) * 100) : 0;
      return `<div class="stat-row"><span>${name}</span><div><strong class="${better ? 'adv' : val < other ? 'behind' : ''}">${fmt(val)}</strong><div class="bar"><i style="width:${width}%"></i></div></div><small>IV ${side.ivs[key]}</small></div>`;
    }).join('');
    const title = `${side.name}${side.shiny ? ' ✨' : ''}`;
    const power = fmt(side.powerWithMoveCooldown);
    const typeChips = side.types.map(type => `<span class="type">${e(type)}</span>`).join('');
    return `<article class="pokemon ${tag}"><header class="pk-head"><div><div class="role">${label}</div><div class="pk-name">${e(title)}</div><div class="types">${typeChips}</div></div><div class="sprite"><img src="${spriteUrl(side)}" alt="${e(side.name)}" onerror="if(!this.dataset.alt){this.dataset.alt='1';this.src='https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${side.spriteId}.png'}else{this.hidden=true}"></div></header><div class="summary-power"><span>Poder PvE estimado</span><strong>${power}</strong><small>melhor golpe: ${e(side.bestMove || '—')} · cooldown incluído</small></div><div class="facts"><div><small>Nível calculado</small><b>${fmt(side.level)}</b></div><div><small>Potência · Qualidade</small><b>P${side.potency} · ${Number(side.quality).toLocaleString('pt-BR',{minimumFractionDigits:3,maximumFractionDigits:3})}</b></div><div><small>IV total</small><b>${side.ivTotal}/192</b></div><div><small>HP combate</small><b>${fmt(side.combatHP)}</b></div></div><h3>Stats comparados</h3><div class="stat-list">${stats}</div><p class="move-line">${tag === 'a' ? `Referência para B: ${pct >= 0 ? '—' : `${Math.abs(pct).toLocaleString('pt-BR',{maximumFractionDigits:1})}% abaixo`}` : `Diferença contra A: ${pct > 0 ? '+' : ''}${pct.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})}%`}</p></article>`;
  }
  function compare(automatic = false) {
    const output = document.getElementById('result');
    const message = document.getElementById('message');
    message.className = 'message'; message.textContent = '';
    try {
      const a = parseFicha(document.getElementById('a').value);
      const b = parseFicha(document.getElementById('b').value);
      validate(a, 'Pokémon A'); validate(b, 'Pokémon B');
      const targetInput = document.getElementById('level').value.trim();
      const level = targetInput ? Number(targetInput) : Math.max(a.level, b.level);
      if (!Number.isInteger(level) || level < 1 || level > 9999) throw Error('O nível comum precisa ser um inteiro entre 1 e 9.999.');
      const result = globalThis.PokeIdleComparator.compare({ mine: a, shop: b, level });
      const pct = result.powerDeltaPct;
      const winner = Math.abs(pct) < .05 ? 'Desempenho praticamente igual' : pct > 0 ? `${b.name} tem maior PvE estimado` : `${a.name} tem maior PvE estimado`;
      const winClass = Math.abs(pct) < .05 ? 'tie' : pct > 0 ? 'b-wins' : 'a-wins';
      const improvement = pct > 0 ? pct : pct < 0 ? ((result.mine.powerWithMoveCooldown / result.shop.powerWithMoveCooldown) - 1) * 100 : 0;
      output.innerHTML = `<div class="result-head"><div><span class="eyebrow">COMPARAÇÃO NO MESMO NÍVEL · NV ${fmt(level)}</span><h2 class="${winClass}">${e(winner)}</h2><p>${pct > 0 ? `${e(b.name)} é ${pct.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})}% acima de ${e(a.name)}.` : pct < 0 ? `${e(a.name)} é ${improvement.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})}% acima de ${e(b.name)}.` : 'Os dois índices ficaram iguais.'}</p></div><div class="delta ${winClass}">${pct > 0 ? '+' : ''}${pct.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})}%<small>B em relação a A</small></div></div><div class="pair">${sideMarkup(result.mine,'a',result,pct)}${sideMarkup(result.shop,'b',result,pct)}</div><p class="fine">Cálculo pelo motor PvE da extensão. O modelo usa stats projetados, golpes disponíveis e recarga baseada em SPD/IV. Efeitos situacionais e equipamentos não entram nesta estimativa.</p>`;
      output.hidden = false;
      if (!hasCompared) {
        hasCompared = true;
        setInputsCollapsed(true);
      }
      if (!automatic) output.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      output.hidden = true;
      message.className = 'message error'; message.textContent = String(error?.message || error);
    }
  }
  document.getElementById('compare').addEventListener('click', compare);
  let hasCompared = false;
  const inputsSection = document.getElementById('inputs');
  const toggleInputsButton = document.getElementById('toggle-inputs');
  function setInputsCollapsed(collapsed) {
    inputsSection.classList.toggle('collapsed', collapsed);
    toggleInputsButton.textContent = collapsed ? 'Editar fichas' : 'Recolher fichas';
    toggleInputsButton.setAttribute('aria-expanded', String(!collapsed));
  }
  toggleInputsButton.addEventListener('click', () => setInputsCollapsed(!inputsSection.classList.contains('collapsed')));
  document.getElementById('clear').addEventListener('click', () => {
    clearTimeout(compareTimer);
    document.getElementById('a').value = '';
    document.getElementById('b').value = '';
    document.getElementById('level').value = '';
    document.getElementById('result').hidden = true;
    document.getElementById('message').className = 'message';
    document.getElementById('message').textContent = '';
    hasCompared = false;
    setInputsCollapsed(false);
    document.getElementById('a').focus();
  });
  document.getElementById('a').addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') compare(); });
  document.getElementById('b').addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') compare(); });
  let compareTimer;
  const scheduleCompare = () => {
    clearTimeout(compareTimer);
    compareTimer = setTimeout(() => {
      const a = document.getElementById('a').value.trim();
      const b = document.getElementById('b').value.trim();
      if (a && b) compare(true);
    }, 450);
  };
  document.getElementById('a').addEventListener('input', scheduleCompare);
  document.getElementById('b').addEventListener('input', scheduleCompare);
  document.getElementById('level').addEventListener('input', scheduleCompare);
  document.getElementById('example').addEventListener('click', () => {
    setInputsCollapsed(false);
    document.getElementById('a').value = `# Blastoise — ficha do PokeIdle\n\n## O pokemon\n- Espécie: Blastoise (#9) — WATER\n- Shiny: não\n- Nível: 1,265\n- Potência: P2 (+5% em todos os stats)\n- Qualidade: 1.517\n\n## Stats\n| Stat | Base da espécie | IV (1–32) | Stat atual |\n|---|---|---|---|\n| HP | 79 | 30 | 2,743 |\n| ATK | 83 | 23 | 2,391 |\n| DEF | 100 | 29 | 2,929 |\n| SP.ATK | 85 | 23 | 2,429 |\n| SP.DEF | 105 | 28 | 2,985 |\n| SPD | 78 | 31 | 2,763 |`;
    document.getElementById('b').value = `# Blastoise — ficha do PokeIdle\n\n## O pokemon\n- Espécie: Blastoise (#9) — WATER\n- Shiny: não\n- Nível: 1,100\n- Potência: P3 (+10% em todos os stats)\n- Qualidade: 1.420\n\n## Stats\n| Stat | Base da espécie | IV (1–32) | Stat atual |\n|---|---|---|---|\n| HP | 79 | 28 | 2,330 |\n| ATK | 83 | 28 | 2,340 |\n| DEF | 100 | 25 | 2,520 |\n| SP.ATK | 85 | 25 | 2,360 |\n| SP.DEF | 105 | 27 | 2,710 |\n| SPD | 78 | 27 | 2,330 |`;
    document.getElementById('level').value = '';
    document.getElementById('message').textContent = 'Exemplo carregado. Comparando…';
    scheduleCompare();
  });
})();
