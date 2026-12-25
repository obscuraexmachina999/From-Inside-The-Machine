/* The Darkroom: a curated photographic archive, not a social feed. New material is held privately
 * in PageEdit drafts until the existing Owner review publishes it. The canonical camera timeline is photo.json. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const page = $('#darkroomRoom'), room = $('#darkroomScene'), card = $('#darkroomCard');
  if (!page || !room || !window.House) return;
  const PATH = 'data/darkroom.json';
  const SECTIONS = {gallery:'Exhibitions', gear:'Gear inventory', studies:'Studies and research',
    learning:'Learning with AI', recipes:'Film simulations', field:'Field notes',
    archive:'Contact sheets and archives', experiments:'Experiments'};
  const COLLABORATORS = {meredith:'Meredith',muse:'Muse',midjourney:'Midjourney'};
  const aiSections = ['learning','experiments'];
  const aiTab = {learning:'all',experiments:'all'};
  const validCollaborator = k => k===undefined || k==='' || Object.hasOwn(COLLABORATORS,k);
  // Photo imports and photo publishing are switched off for this release; text records, editing, collaborator tabs,
  // portfolio links and the filter lab are unaffected. The upload code stays here for future testing, and the full
  // upload-enabled version is kept on the branch claude/darkroom-photo-uploads. Turn on only after the controlled
  // publishing test (Formless-User-Prompt-Studies, branch darkroom-publish-test) has passed.
  const PHOTO_UPLOADS = false;
  const PHOTOS_OFF = 'Photo imports and photo publishing are switched off in this release. Import Markdown, text or JSON notes instead.';
  const ASSET = /^assets\/darkroom\/[a-z0-9-]+\.jpg$/;
  const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
  // Display-only effects; these are creative approximations, not camera film-simulation recipes.
  const FILTERS = {
    original:['Original','brightness(1)'],
    mono:['High-contrast monochrome','grayscale(1) contrast(1.45)'],
    blue:['Blue hour','sepia(.25) hue-rotate(165deg) saturate(.8) brightness(.85)'],
    dawn:['Pale dawn','contrast(.78) brightness(1.18) saturate(.65)'],
    warm:['Warm vintage','sepia(.65) contrast(1.1)'],
    vivid:['Vivid color','saturate(1.65) contrast(1.15)'],
    negative:['Negative','invert(1)']
  };
  const TRIALS = [
    ['Remove the color and make the blacks deeper.','mono'],
    ['Make the colors look like a faded morning print.','dawn'],
    ['Reverse the light and dark values like a film negative.','negative']
  ];
  const ROOM_FRAME='room-artwork', effects=new Map();
  let unlocked=false, frame=ROOM_FRAME, trial=0, feedback='';
  const clone = x => JSON.parse(JSON.stringify(x));
  const owner = () => !!(window.Owner && window.Owner.isOn());
  let live = null, draft = null, loadPromise = null, loadError = false, active = '', opener = null, importing = false;
  const el = (tag, text, cls) => { const n=document.createElement(tag); if(text != null)n.textContent=text; if(cls)n.className=cls; return n; };
  const records = () => ((owner() && draft) || live || {records:[]}).records || [];
  const imageSrc = (s, local) => ASSET.test(s || '') || (local && JPEG.test(s || '')) ? s : '';
  function link(text, href) { const a=el('a',text,'btn small'); a.href=href; return a; }
  function preparePublish(obj) {
    const json = clone(obj), images = {};
    if(!PHOTO_UPLOADS && (json.records||[]).some(r=>JPEG.test(r.image||''))) throw new Error('Draft photographs cannot be published in this release; remove them from the Darkroom draft first.');
    for(const r of json.records || []) {
      if(JPEG.test(r.image || '')) {
        if(!ASSET.test(r.asset || '')) throw new Error('A draft photograph is missing its asset name; reimport it.');
        images[r.asset]=r.image.split(',')[1]; r.image=r.asset;
      }
      delete r.asset;
    }
    return {json,images};
  }
  /* Convert the uploaded copy in a draft only when that exact referenced photograph made it into the commit. */
  function normalizePublished(obj, committed) {
    const out=clone(obj), byId=new Map((committed.records||[]).map(r=>[r.id,r]));
    for(const r of out.records||[]) if(JPEG.test(r.image||'') && byId.get(r.id)?.image===r.asset) {r.image=r.asset; delete r.asset;}
    return out;
  }
  function checkRecords(obj) {
    const issues=[];
    if(!obj || !Array.isArray(obj.records)) return ['Records must be an array.'];
    const ids=new Set();
    for(const r of obj.records) {
      if(!r || typeof r!=='object') {issues.push('Each record needs fields.'); continue;}
      if(ids.has(r.id)) issues.push('Duplicate record id: '+r.id); ids.add(r.id);
      if(!SECTIONS[r.category]) issues.push('Unknown destination: '+r.category);
      if(!validCollaborator(r.collaborator)) issues.push('Unknown AI collaborator: '+r.collaborator);
      const content=[r.title,r.body,r.source,r.series].join('\n');
      if(/github_pat_[a-z0-9_]{20,}|\bghp_[a-z0-9]{30,}|\bsk_live_[a-z0-9]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY/i.test(content)
        || /app\.notion\.com|notion\.so\/[0-9a-f]{32}|chatgpt\.com\/c\//i.test(content)) issues.push('Remove private links or credentials from '+(r.title||'the record'));
      if(r.image && !imageSrc(r.image,true)) issues.push('Unsupported image reference in '+r.title);
      if(JPEG.test(r.image||'') && !ASSET.test(r.asset||'')) issues.push('Draft image must have its own asset path.');
      if(!PHOTO_UPLOADS && JPEG.test(r.image||'')) issues.push('Draft photographs cannot be published in this release: remove '+r.title+'.');
    }
    return issues;
  }
  async function load() {
    if(live) return live;
    if(loadPromise) return loadPromise;
    loadPromise=fetch(PATH,{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('Archive unavailable');return r.json();})
      .then(d=>{if(!d || !Array.isArray(d.records))throw Error('Invalid archive');live=d;loadError=false;return d;})
      .catch(()=>{loadError=true;return null;}).finally(()=>{loadPromise=null;if(active && active!=='owner')render();});
    return loadPromise;
  }
  function preview(d) {draft=d ? clone(d) : null; if(active && active!=='owner')render();}
  function open(kind, from) {
    if(kind==='owner' && !owner())return;
    opener=from||document.activeElement;active=kind;room.inert=true;card.hidden=false;
    $('#darkroomOwner').hidden=kind!=='owner';
    render();$('#darkroomCardTitle').focus({preventScroll:true});
    if(!live)load();
  }
  function close(quiet=false) {
    if(card.hidden)return false;
    card.hidden=true;room.inert=false;active='';
    $('#darkroomOwner').hidden=true;
    if(!quiet && opener && opener.isConnected)opener.focus({preventScroll:true});
    opener=null;return true;
  }
  function discovered(){
    try{return unlocked||!!JSON.parse(localStorage.getItem(window.Found?.KEY||'fitm.found.v1')||'{}')?.['darkroom-frame'];}
    catch(e){return unlocked;}
  }
  function effect(id){return FILTERS[effects.get(id)||'original'][1];}
  function applyRoomEffect(){room.querySelector('.scene-img').style.setProperty('--darkroom-filter',effect(ROOM_FRAME));}
  function frames(){
    return [{id:ROOM_FRAME,title:'Darkroom scene',src:'assets/darkroom.webp'}].concat(records()
      .map(r=>({id:r.id,title:r.title,section:SECTIONS[r.category],src:imageSrc(r.image,owner()&&!!draft)})).filter(r=>r.src));
  }
  function filterLab(box){
    const images=frames(), current=images.find(r=>r.id===frame)||images[0];
    frame=current.id;
    const tools=el('div',null,'darkroom-lab-tools'), choose=el('select'), filter=el('select');
    choose.id='darkroomFrameSelect'; filter.id='darkroomFilterSelect';
    for(const r of images){const o=el('option',(r.section?r.section+' — ':'')+r.title);o.value=r.id;choose.append(o);}
    for(const [key,[label]] of Object.entries(FILTERS)){const o=el('option',label);o.value=key;filter.append(o);}
    choose.value=frame; filter.value=effects.get(frame)||'original';
    const label=(text,forId)=>{const n=el('label',text);n.htmlFor=forId;return n;};
    tools.append(label('Frame','darkroomFrameSelect'),choose,label('Filter','darkroomFilterSelect'),filter);
    const photo=el('img',null,'darkroom-lab-photo');photo.src=current.src;photo.alt=current.title;
    const compare=el('button','Show original','btn small');compare.type='button';compare.setAttribute('aria-pressed','false');
    const reset=el('button','Reset all filters','btn small');reset.type='button';
    const actions=el('div',null,'row');actions.append(compare,reset);
    const status=el('p',feedback,'muted');status.setAttribute('role','status');
    const mission=el('p',trial<TRIALS.length?'Exposure '+(trial+1)+' of '+TRIALS.length+': '+TRIALS[trial][0]:'Contact sheet complete. All three exposures matched!');
    const submit=el('button',trial<TRIALS.length?'Check exposure':'Play again','btn');submit.type='button';
    let comparing=false;
    const refresh=()=>{photo.style.filter=comparing?FILTERS.original[1]:effect(frame);};
    refresh();
    choose.addEventListener('change',()=>{frame=choose.value;feedback='';render();$('#darkroomFrameSelect').focus();});
    filter.addEventListener('change',()=>{effects.set(frame,filter.value);applyRoomEffect();comparing=false;compare.textContent='Show original';compare.setAttribute('aria-pressed','false');refresh();});
    compare.addEventListener('click',()=>{comparing=!comparing;compare.textContent=comparing?'Show filtered':'Show original';compare.setAttribute('aria-pressed',String(comparing));refresh();});
    reset.addEventListener('click',()=>{effects.clear();applyRoomEffect();feedback='All frames restored to their original appearance.';render();$('#darkroomFilterSelect').focus();});
    submit.addEventListener('click',()=>{
      if(trial===TRIALS.length){trial=0;feedback='';}
      else if(filter.value===TRIALS[trial][1]){trial++;feedback=trial===TRIALS.length?'Three out of three. Nice work!':'Correct. Next exposure.';}
      else feedback='Not quite. Try a different filter; you have unlimited attempts.';
      render();$('#darkroomContent button[data-lab-check]').focus();
    });
    submit.dataset.labCheck='';
    box.append(el('p','Choose any frame and experiment. Effects stay in this visit; nothing changes the original or gets published.','muted'),tools,photo,actions,el('h3','Three-exposure challenge'),mission,submit,status);
  }
  function recordCard(r) {
    const article=el('article',null,'darkroom-record'), src=imageSrc(r.image,owner() && !!draft);
    if(src){const img=el('img');img.src=src;img.alt=r.title||'Photograph';img.loading='lazy';img.style.filter=effect(r.id);article.append(img);}
    article.append(el('h3',r.title));
    const meta=[(Object.hasOwn(COLLABORATORS,r.collaborator)?COLLABORATORS[r.collaborator]:'') ,r.series,r.date,r.source].filter(Boolean).join(' · ');
    if(meta)article.append(el('p',meta,'muted small'));
    if(r.body){const body=el('div',null,'darkroom-body');if(window.RoomMarkdown)body.innerHTML=window.RoomMarkdown(r.body);else body.textContent=r.body;article.append(body);}
    return article;
  }
  function render() {
    if(!active)return;
    const box=$('#darkroomContent');box.replaceChildren();
    $('#darkroomCardTitle').textContent=active==='index'?'Contents':active==='owner'?'Owner workspace':active==='secret'?'The unexposed frame':SECTIONS[active]||'The Darkroom';
    if(active==='owner')return;
    if(active==='index'){
      const list=el('div',null,'darkroom-index');
      for(const [k,v] of Object.entries(SECTIONS)){const b=el('button',v,'btn');b.type='button';b.addEventListener('click',()=>{active=k;render();$('#darkroomCardTitle').focus();});list.append(b);}
      if(discovered()){const b=el('button','The unexposed frame','btn');b.type='button';b.addEventListener('click',()=>{active='secret';render();$('#darkroomCardTitle').focus();});list.append(b);}
      box.append(list);return;
    }
    if(active==='secret'){
      filterLab(box);
      return;
    }
    if(owner() && draft)box.append(el('p','PRIVATE DRAFT PREVIEW — not published.','tube-preview'));
    const photo=window.Photo?.snapshot()||{};
    if(active==='gear'){
      const gear=el('div',null,'darkroom-grid');
      for(const g of photo.gear||[])gear.append(recordCard({title:[g.brand,g.body].filter(Boolean).join(' '),body:g.note||'',series:g.status==='current'?'Current':'Retired / sold'}));
      if(gear.childElementCount)box.append(el('h3','Camera timeline'),gear);
      if(owner())box.append(link('Edit canonical camera inventory','#photo'));
    }
    if(active==='gallery'){
      const a=link('View my 500px portfolio','https://500px.com/p/aviewfrombelow85?type=brand&theme=dark');
      a.target='_blank';a.rel='noopener noreferrer';box.append(a);
    }
    if(active==='archive'){
      const a=link('Browse my Flickr archive','https://flickr.com/photos/204411237@N06');
      a.target='_blank';a.rel='noopener noreferrer';box.append(a);
    }
    if(active==='experiments'){
      const a=link('Browse my AI-generated work on Instagram','https://www.instagram.com/filius_caliginis_aeternae/');
      a.target='_blank';a.rel='noopener noreferrer';box.append(a);
    }
    if(active==='recipes' && /^https:\/\/[^\s]+$/.test(photo.cookbook||'')) {
      const a=link('Open The JPEG Alchemist Cookbook',photo.cookbook);a.target='_blank';a.rel='noopener noreferrer';box.append(a);
    }
    if(aiSections.includes(active)){
      const tabs=el('div',null,'darkroom-ai-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','AI collaborator');
      for(const [id,name] of [['all','All'],...Object.entries(COLLABORATORS)]){
        const selected=aiTab[active]===id, b=el('button',name,'btn small'+(selected?' primary':''));
        b.type='button';b.dataset.aiCollaborator=id;b.setAttribute('aria-pressed',String(selected));
        b.addEventListener('click',()=>{aiTab[active]=id;render();box.querySelector('[data-ai-collaborator="'+id+'"]').focus();});tabs.append(b);
      }
      box.append(tabs);
    }
    if(!live && !draft){box.append(el('p',loadError?'The archive could not be loaded. Close and reopen to retry.':'Loading archive…','muted'));return;}
    const list=records().filter(r=>r.category===active && (!aiSections.includes(active)||aiTab[active]==='all'||r.collaborator===aiTab[active]));
    if(!list.length){box.append(el('p',active==='gear'?'No additional inventory entries published.':'Nothing has been published to this collection yet.','empty'));return;}
    // The series order is owner-controlled; show each named series as its own contact sheet.
    const groups=new Map();
    for(const r of list){const k=r.series||'';if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
    for(const [series,items] of groups){if(series)box.append(el('h3',series));const grid=el('div',null,'darkroom-grid');items.forEach(r=>grid.append(recordCard(r)));box.append(grid);}
  }
  const uuid=()=>crypto.randomUUID().toLowerCase();
  function record(input, fallback, collaboratorFallback='') {
    if(!input || typeof input!=='object' || Array.isArray(input))throw Error('A JSON record must be an object.');
    const category=input.category||fallback;
    if(!Object.hasOwn(SECTIONS,category))throw Error('Unknown destination: '+category);
    const title=String(input.title||'').trim();
    if(!title || title.length>180)throw Error('Every record needs a title (1–180 characters).');
    const date=String(input.date||'');if(date && !/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Dates must be YYYY-MM-DD.');
    const collaborator=String(input.collaborator??collaboratorFallback).trim().toLowerCase();
    if(!validCollaborator(collaborator))throw Error('Unknown AI collaborator: '+collaborator);
    const r={id:uuid(),category,collaborator,title,body:String(input.body||''),date,source:String(input.source||''),series:String(input.series||''),image:''};
    if(r.body.length>40000||r.source.length>300||r.series.length>100)throw Error('A record exceeds its field limit.');
    // JSON imports deliberately do not load remote images or carry unreviewed embedded images/paths.
    if(input.image)throw Error('Import photographs as image files rather than references in JSON.');
    return r;
  }
  function photoData(file){
    return new Promise((resolve,reject)=>{
      if(file.size>20*1024*1024)return reject(Error('Image exceeds the 20 MB input limit.'));
      const url=URL.createObjectURL(file),img=new Image();
      img.onload=()=>{try{
        const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
        c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
        const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
        let data=c.toDataURL('image/jpeg',.84);if(data.length>900000)data=c.toDataURL('image/jpeg',.65);
        if(!JPEG.test(data)||data.length>900000)throw Error('Photograph still too large for a browser draft.');
        resolve(data);
      }catch(e){reject(e);}finally{URL.revokeObjectURL(url);}};
      img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Image could not be decoded.'));};img.src=url;
    });
  }
  function parseText(text,name,kind,collaborator) {
    const t=text.trim();if(!t)return [];
    if(/\.json$/i.test(name)||/^[\[{]/.test(t)){
      const doc=JSON.parse(t),list=Array.isArray(doc)?doc:doc.records;
      if(!Array.isArray(list))throw Error('JSON must be an array or an object with records.');
      return list.map(x=>record(x,kind,collaborator));
    }
    const heading=t.match(/^#\s+(.+)$/m);
    return [record({title:heading?heading[1].trim():name.replace(/\.[^.]+$/,'')||'Imported notes',body:t},kind,collaborator)];
  }
  async function importDraft(){
    if(!owner()||importing)return;
    const status=$('#darkroomImportStatus');importing=true;$('#darkroomImport').disabled=true;
    try {
      const base=await load();if(!base)throw Error('The published archive must load before importing.');
      const snap=window.PageEdit.recordOf(PATH),prior=window.PageEdit.draftOf(PATH),next=clone(prior?.data||base);
      const kind=$('#darkroomCategory').value, collaborator=$('#darkroomCollaborator').value, files=[...$('#darkroomFiles').files], paste=$('#darkroomPaste').value;
      if(files.length>30)throw Error('Import at most 30 files per batch.');
      const additions=[];
      for(const f of files){
        if(/\.(jpe?g|png|webp)$/i.test(f.name)){
          if(!PHOTO_UPLOADS)throw Error(PHOTOS_OFF);
          const r=record({title:f.name.replace(/\.[^.]+$/,'')},kind,collaborator);
          r.image=await photoData(f);r.asset='assets/darkroom/'+uuid()+'.jpg'; additions.push(r);
        }else if(/\.(md|txt|json)$/i.test(f.name)){
          if(f.size>1024*1024)throw Error('Text file exceeds 1 MB. Split it into smaller files.');
          additions.push(...parseText(await f.text(),f.name,kind,collaborator));
        }else throw Error('Unsupported file: '+f.name);
      }
      if(paste.trim())additions.push(...parseText(paste,'Pasted notes',kind,collaborator));
      if(!additions.length)throw Error('Select files or paste material first.');
      next.records.push(...additions);
      if(next.records.length>1000)throw Error('Archive is limited to 1,000 records per file.');
      const issues=checkRecords(next);if(issues.length)throw Error(issues[0]);
      if(window.PageEdit.recordOf(PATH)!==snap)throw Error('The draft changed in another editor. Your inputs are retained; review and retry.');
      if(!owner()||!window.PageEdit.adopt(PATH,next,prior?.base||base))throw Error('Draft not saved. Browser storage may be full. Inputs are retained; export a backup and try a smaller batch.');
      draft=next;$('#darkroomPaste').value='';$('#darkroomFiles').value='';
      status.textContent=additions.length+' record(s) imported privately. Edit and preview before publishing.';
    } catch(e){status.textContent='Not saved: '+e.message;}
    finally{importing=false;$('#darkroomImport').disabled=false;}
  }
  function backup(){
    if(!owner()||!live)return;
    const content=window.PageEdit.draftOf(PATH)?.data||draft||live,blob=new Blob([JSON.stringify(content,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
    const a=el('a');a.href=url;a.download='darkroom-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function enter(){
    const img=room.querySelector('img[data-src]');if(img){img.src=img.dataset.src;img.removeAttribute('data-src');}
    applyRoomEffect();room.removeAttribute('data-safelight');room.querySelector('[data-darkroom="secret"]').hidden=true;
    requestAnimationFrame(()=>{room.scrollLeft=(room.scrollWidth-room.clientWidth)/2;});
    load();
    window.Photo?.ready?.then(()=>{if(active==='gear'||active==='recipes')render();});
  }
  room.querySelectorAll('[data-darkroom]').forEach(b=>b.addEventListener('click',()=>{
    const k=b.dataset.darkroom;
    if(k==='light'){const off=room.dataset.safelight!=='off';room.dataset.safelight=off?'off':'on';room.querySelector('[data-darkroom="secret"]').hidden=!off;return;}
    if(k==='secret'){unlocked=true;window.Found?.mark('darkroom-frame');}
    open(k,b);
  }));
  $('#darkroomIndex').addEventListener('click',e=>open('index',e.currentTarget));
  $('#darkroomManage').addEventListener('click',e=>open('owner',e.currentTarget));
  $('#darkroomClose').addEventListener('click',()=>close());
  $('#darkroomImport').addEventListener('click',importDraft);
  $('#darkroomBackup').addEventListener('click',backup);
  for(const [k,v] of Object.entries(SECTIONS)){const o=el('option',v);o.value=k;$('#darkroomCategory').append(o);}
  for(const [k,v] of Object.entries(COLLABORATORS)){const o=el('option',v);o.value=k;$('#darkroomCollaborator').append(o);}
  if(!PHOTO_UPLOADS){
    $('#darkroomFiles').accept='.md,.txt,.json,text/markdown,text/plain,application/json';
    const lab=document.querySelector('label[for="darkroomFiles"]');if(lab)lab.textContent='Import Markdown, text or structured JSON (photo imports are off in this release)';
  }
  window.Darkroom={preview,preparePublish,normalizePublished,checkRecords,photoUploads:PHOTO_UPLOADS};
  window.House.register({id:'darkroom',hash:'darkroom',el:page,enter,leave:()=>close(true),escape:()=>close()});
})();
