const $ = (s) => document.querySelector(s);
const messagesEl = $('#messages');
const input = $('#messageInput');
const STORAGE = {history:'tovarish.web.history.v1',notes:'tovarish.web.notes.v1',speech:'tovarish.web.speech.v1',keep:'tovarish.web.keep.v1'};
let history = safeRead(STORAGE.history, []);
let notes = safeRead(STORAGE.notes, []);
let recognition = null;
let listening = false;

function safeRead(key, fallback){try{return JSON.parse(localStorage.getItem(key)) ?? fallback}catch{return fallback}}
function persist(){if($('#historyToggle').checked)localStorage.setItem(STORAGE.history,JSON.stringify(history.slice(-80)));else localStorage.removeItem(STORAGE.history);localStorage.setItem(STORAGE.notes,JSON.stringify(notes));}
function escapeHTML(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function timeLabel(){return new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date())}
function addMessage(role,text,save=true){const article=document.createElement('article');article.className=`message ${role}`;article.innerHTML=role==='assistant'?`<div class="avatar">Т</div><div class="bubble"><div class="bubble-meta">ТОВАРИЩ <span>${timeLabel()}</span></div>${escapeHTML(text)}</div>`:`<div class="bubble">${escapeHTML(text)}</div>`;messagesEl.append(article);messagesEl.scrollTop=messagesEl.scrollHeight;if(save){history.push({role,text});persist()}}
function speak(text){if(!$('#speechToggle').checked||!('speechSynthesis'in window))return;window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='ru-RU';u.rate=1;window.speechSynthesis.speak(u)}
function respond(text){addMessage('assistant',text);speak(text)}
function splitSteps(text){return text.replace(/\s+(?:затем|после этого|потом)\s+/gi,'|').split(/[;|]+/).map(x=>x.trim()).filter(Boolean)}
function parseCommand(raw){
  const t=raw.trim(), low=t.toLocaleLowerCase('ru');
  const noteMatch=t.match(/(?:создай|добавь|сохрани|запиши)\s+(?:мне\s+)?заметк[уыи]?\s*[:—-]?\s*(.+)/i);
  if(noteMatch&&noteMatch[1].trim()){
    notes.unshift({text:noteMatch[1].trim(),created:new Date().toISOString()});
    localStorage.setItem(STORAGE.notes,JSON.stringify(notes));
    return `Сохранил заметку. Всего заметок: ${notes.length}.`;
  }
  if(/^(?:покажи|список|открой)\s+заметк/.test(low)||low.includes('мои заметки'))
    return notes.length?`Твои заметки:\n${notes.slice(0,20).map((n,i)=>`${i+1}. ${n.text}`).join('\n')}`:'Пока заметок нет.';
  if(/который час|сколько времени|текущее время/.test(low))
    return `Сейчас ${new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date())}.`;
  if(/какое сегодня число|какая сегодня дата|сегодняшняя дата/.test(low))
    return `Сегодня ${new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date())}.`;
  const search=t.match(/(?:найди|поищи|загугли|ищи|поиск(?:ай)?)(?:\s+в\s+интернете)?\s+(.+)/i);
  if(search&&search[1]){const q=search[1].trim();window.open(`https://www.google.com/search?q=${encodeURIComponent(q)}`,'_blank','noopener');return `Открываю поиск: ${q}.`;}
  const map=t.match(/(?:найди|покажи|построй|открой)\s+(?:мне\s+)?(?:на\s+)?(?:карте|картах|маршрут|место|адрес)?\s*(?:карту|карты)?\s*(.*)/i);
  if(/карт|маршрут|рядом со мной/.test(low)){const q=(map&&map[1].trim())||t;window.open(`https://maps.apple.com/?q=${encodeURIComponent(q)}`,'_blank','noopener');return `Открываю Карты: ${q}.`;}
  const site=t.match(/(?:открой|зайди на|перейди на)\s+([\wа-яё.-]+\.[a-zа-я]{2,}(?:\/[^\s]*)?)/i);
  if(site){let url=site[1];if(!/^https?:\/\//i.test(url))url='https://'+url;window.open(url,'_blank','noopener');return `Открываю ${site[1]}.`;}
  if(/помощь|что ты умеешь|команды/.test(low))return 'Я умею сохранять и показывать заметки, сообщать дату и время, открывать поиск и Apple Карты, переходить на сайты. Несколько команд можно объединять словами «потом» и «затем». Это автономная базовая версия: генеративная модель пока не подключена.';
  return 'Я пока работаю в базовом локальном режиме без большой языковой модели. Попробуй «Создай заметку: …», «Покажи заметки», «Который час?», «Найди в интернете …» или «Открой карты и найди парк».';
}
function handleText(text){const clean=text.trim();if(!clean)return;addMessage('user',clean);const results=splitSteps(clean).map(parseCommand);respond(results.join('\n\n'));}
$('#composer').addEventListener('submit',e=>{e.preventDefault();handleText(input.value);input.value='';input.focus()});
document.querySelectorAll('.quick-card').forEach(b=>b.addEventListener('click',()=>{input.value=b.dataset.prompt;input.focus();if(!input.value.endsWith(' '))handleText(input.value)}));
$('#clearBtn').addEventListener('click',()=>{history=[];localStorage.removeItem(STORAGE.history);messagesEl.innerHTML='';addMessage('assistant','Диалог очищен. Я на связи.');});
$('#settingsBtn').addEventListener('click',()=>$('#settingsDialog').showModal());$('#closeSettings').addEventListener('click',()=>$('#settingsDialog').close());
$('#speechToggle').checked=localStorage.getItem(STORAGE.speech)!=='false';$('#historyToggle').checked=localStorage.getItem(STORAGE.keep)!=='false';
$('#speechToggle').addEventListener('change',e=>localStorage.setItem(STORAGE.speech,String(e.target.checked)));$('#historyToggle').addEventListener('change',e=>{localStorage.setItem(STORAGE.keep,String(e.target.checked));persist()});
$('#exportNotes').addEventListener('click',()=>{const blob=new Blob([notes.map((n,i)=>`${i+1}. ${n.text}`).join('\n\n')],{type:'text/plain;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Tovarish-notes.txt';a.click();URL.revokeObjectURL(a.href)});
function renderHistory(){if(!history.length)return;messagesEl.innerHTML='';history.forEach(m=>{const article=document.createElement('article');article.className=`message ${m.role}`;article.innerHTML=m.role==='assistant'?`<div class="avatar">Т</div><div class="bubble"><div class="bubble-meta">ТОВАРИЩ</div>${escapeHTML(m.text)}</div>`:`<div class="bubble">${escapeHTML(m.text)}</div>`;messagesEl.append(article)});messagesEl.scrollTop=messagesEl.scrollHeight}
renderHistory();
function startListening(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR){respond('В этом браузере нет встроенного распознавания речи. На iPhone можно нажать микрофон на клавиатуре и надиктовать сообщение в поле ввода.');return}if(listening){recognition.stop();return}recognition=new SR();recognition.lang='ru-RU';recognition.interimResults=false;recognition.maxAlternatives=1;recognition.onstart=()=>{listening=true;$('#micBtn').classList.add('listening');$('#micCaption').textContent='СЛУШАЮ…'};recognition.onend=()=>{listening=false;$('#micBtn').classList.remove('listening');$('#micCaption').textContent='НАЖМИ, ЧТОБЫ ГОВОРИТЬ'};recognition.onerror=()=>{respond('Не получилось распознать речь. Попробуй ещё раз или воспользуйся микрофоном клавиатуры.')};recognition.onresult=e=>handleText(e.results[0][0].transcript);try{recognition.start()}catch{respond('Не удалось запустить микрофон. Проверь разрешение Safari.') }}
$('#micBtn').addEventListener('click',startListening);
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
function updateConnection(){ $('#connectionState').textContent=navigator.onLine?'ГОТОВ · ЛОКАЛЬНЫЕ ФУНКЦИИ':'ОФЛАЙН · ЛОКАЛЬНЫЕ ФУНКЦИИ'; } updateConnection();window.addEventListener('online',updateConnection);window.addEventListener('offline',updateConnection);
