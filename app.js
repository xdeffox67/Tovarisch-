const $ = (s) => document.querySelector(s);
const messagesEl = $('#messages');
const input = $('#messageInput');
const STORAGE = {history:'tovarish.web.history.v2',notes:'tovarish.web.notes.v1',speech:'tovarish.web.speech.v1',keep:'tovarish.web.keep.v1'};
let history = safeRead(STORAGE.history, []);
let notes = safeRead(STORAGE.notes, []);
let recognition = null;
let listening = false;
let busy = false;

function safeRead(key, fallback){try{return JSON.parse(localStorage.getItem(key)) ?? fallback}catch{return fallback}}
function persist(){if($('#historyToggle').checked)localStorage.setItem(STORAGE.history,JSON.stringify(history.slice(-80)));else localStorage.removeItem(STORAGE.history);localStorage.setItem(STORAGE.notes,JSON.stringify(notes));}
function timeLabel(){return new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date())}
function addMessage(role,text,save=true){
  const article=document.createElement('article');article.className=`message ${role}`;
  if(role==='assistant'){
    const avatar=document.createElement('div');avatar.className='avatar';avatar.textContent='т';
    const content=document.createElement('div');content.className='message-content';
    const meta=document.createElement('div');meta.className='bubble-meta';meta.textContent=`ТОВАРИЩ · ${timeLabel()}`;
    const bubble=document.createElement('div');bubble.className='bubble';bubble.textContent=text;
    content.append(meta,bubble);article.append(avatar,content);
  } else {const content=document.createElement('div');content.className='message-content';const bubble=document.createElement('div');bubble.className='bubble';bubble.textContent=text;content.append(bubble);article.append(content);}
  messagesEl.append(article);messagesEl.scrollTop=messagesEl.scrollHeight;
  if(save){history.push({role,content:text});history=history.slice(-80);persist()}
  return article;
}
function speak(text){if(!$('#speechToggle').checked||!('speechSynthesis'in window))return;window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='ru-RU';u.rate=1;window.speechSynthesis.speak(u)}
function respond(text){addMessage('assistant',text);speak(text)}
function setBusy(value){busy=value;$('#sendBtn').disabled=value;$('#messageInput').disabled=value;$('#micBtn').disabled=value;$('#connectionState').textContent=value?'ДУМАЮ…':(navigator.onLine?'ИИ ГОТОВ':'НЕТ СЕТИ')}
function apiUrl(){return window.TOVARISH_CONFIG?.apiUrl||''}
function localAction(text){
  const t=text.trim(),low=t.toLocaleLowerCase('ru');
  const noteMatch=t.match(/(?:создай|добавь|сохрани|запиши)\s+(?:мне\s+)?заметк[уыи]?\s*[:—-]?\s*(.+)/i);
  if(noteMatch&&noteMatch[1].trim()){notes.unshift({text:noteMatch[1].trim(),created:new Date().toISOString()});localStorage.setItem(STORAGE.notes,JSON.stringify(notes));return `Сохранил заметку. Всего заметок: ${notes.length}.`;}
  if(/^(?:покажи|список|открой)\s+заметк/.test(low)||low.includes('мои заметки'))return notes.length?`Твои заметки:\n${notes.slice(0,20).map((n,i)=>`${i+1}. ${n.text}`).join('\n')}`:'Пока заметок нет.';
  if(/который час|сколько времени|текущее время/.test(low))return `Сейчас ${new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date())}.`;
  if(/какое сегодня число|какая сегодня дата|сегодняшняя дата/.test(low))return `Сегодня ${new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date())}.`;
  const map=t.match(/^(?:открой|покажи|построй)\s+(?:мне\s+)?(?:apple\s+)?карты(?:\s+(?:и\s+)?(?:найди|покажи)\s+(.+))?$/i);
  if(map){const q=(map[1]||'').trim()||'карта';window.open(`https://maps.apple.com/?q=${encodeURIComponent(q)}`,'_blank','noopener');return `Открываю Карты: ${q}.`;}
  const site=t.match(/^открой\s+(https?:\/\/\S+|[\wа-яё.-]+\.[a-zа-я]{2,}(?:\/\S*)?)$/i);
  if(site){let url=site[1];if(!/^https?:\/\//i.test(url))url='https://'+url;window.open(url,'_blank','noopener');return `Открываю ${site[1]}.`;}
  return null;
}
async function askAI(userText){
  const endpoint=apiUrl();
  if(!endpoint||endpoint.includes('PASTE-YOUR')){respond('ИИ ещё не подключён к серверу. Нужно завершить настройку Cloudflare и указать адрес Worker в config.js.');return;}
  if(!navigator.onLine){respond('Сейчас нет подключения к интернету. Локальные заметки доступны, но ИИ-ответ требует сети.');return;}
  setBusy(true);
  const pending=addMessage('assistant','Печатает…',false);pending.classList.add('pending');
  const recent=history.slice(-12).map(m=>({role:m.role,content:m.content||m.text||''}));
  try{
    const response=await fetch(endpoint.replace(/\/$/, '')+'/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:recent})});
    const data=await response.json().catch(()=>({}));
    pending.remove();
    if(!response.ok)throw new Error(data.error||`Ошибка сервера (${response.status})`);
    if(typeof data.answer!=='string'||!data.answer.trim())throw new Error('ИИ вернул пустой ответ.');
    respond(data.answer.trim());
  }catch(error){pending.remove();respond(`Не получилось получить ответ от ИИ: ${error.message||'неизвестная ошибка'}. Попробуй ещё раз чуть позже.`)}
  finally{setBusy(false);input.focus()}
}
async function handleText(text){const clean=text.trim();if(!clean||busy)return;addMessage('user',clean);const action=localAction(clean);if(action){respond(action);return;}await askAI(clean)}
$('#composer').addEventListener('submit',async e=>{e.preventDefault();const value=input.value;input.value='';await handleText(value)});
document.querySelectorAll('.quick-card').forEach(b=>b.addEventListener('click',()=>{input.value=b.dataset.prompt;input.focus();if(!input.value.endsWith(' '))$('#composer').requestSubmit()}));
$('#clearBtn').addEventListener('click',()=>{history=[];localStorage.removeItem(STORAGE.history);messagesEl.innerHTML='';respond('Диалог очищен. Я на связи.');});
$('#settingsBtn').addEventListener('click',()=>$('#settingsDialog').showModal());$('#closeSettings').addEventListener('click',()=>$('#settingsDialog').close());
$('#speechToggle').checked=localStorage.getItem(STORAGE.speech)!=='false';$('#historyToggle').checked=localStorage.getItem(STORAGE.keep)!=='false';
$('#speechToggle').addEventListener('change',e=>localStorage.setItem(STORAGE.speech,String(e.target.checked)));$('#historyToggle').addEventListener('change',e=>{localStorage.setItem(STORAGE.keep,String(e.target.checked));persist()});
$('#exportNotes').addEventListener('click',()=>{const blob=new Blob([notes.map((n,i)=>`${i+1}. ${n.text}`).join('\n\n')],{type:'text/plain;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Tovarish-notes.txt';a.click();URL.revokeObjectURL(a.href)});
function renderHistory(){if(!history.length)return;messagesEl.innerHTML='';history.forEach(m=>{const role=m.role==='assistant'?'assistant':'user';const text=m.content||m.text||'';const article=document.createElement('article');article.className=`message ${role}`;if(role==='assistant'){const avatar=document.createElement('div');avatar.className='avatar';avatar.textContent='т';const content=document.createElement('div');content.className='message-content';const meta=document.createElement('div');meta.className='bubble-meta';meta.textContent='ТОВАРИЩ';const bubble=document.createElement('div');bubble.className='bubble';bubble.textContent=text;content.append(meta,bubble);article.append(avatar,content)}else{const content=document.createElement('div');content.className='message-content';const bubble=document.createElement('div');bubble.className='bubble';bubble.textContent=text;content.append(bubble);article.append(content)}messagesEl.append(article)});messagesEl.scrollTop=messagesEl.scrollHeight}
renderHistory();
function startListening(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR){respond('В этом браузере нет встроенного распознавания речи. На iPhone можно нажать микрофон на клавиатуре и надиктовать сообщение в поле ввода.');return}if(listening){recognition.stop();return}recognition=new SR();recognition.lang='ru-RU';recognition.interimResults=false;recognition.maxAlternatives=1;recognition.onstart=()=>{listening=true;$('#micBtn').classList.add('listening');$('#micCaption').textContent='Слушаю…'};recognition.onend=()=>{listening=false;$('#micBtn').classList.remove('listening');$('#micCaption').textContent='Нажмите на микрофон, чтобы говорить'};recognition.onerror=()=>respond('Не получилось распознать речь. Попробуй ещё раз или воспользуйся микрофоном клавиатуры.');recognition.onresult=e=>{input.value=e.results[0][0].transcript;$('#composer').requestSubmit()};try{recognition.start()}catch{respond('Не удалось запустить микрофон. Проверь разрешение Safari.')}}
$('#micBtn').addEventListener('click',startListening);
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
function updateConnection(){const configured=apiUrl()&&!apiUrl().includes('PASTE-YOUR');$('#connectionState').textContent=!navigator.onLine?'ОФЛАЙН':(configured?'ИИ ГОТОВ':'НАСТРОЙКА ИИ');}updateConnection();window.addEventListener('online',updateConnection);window.addEventListener('offline',updateConnection);
