const $ = id => document.getElementById(id);
const letters = ['A','B','C','D'];
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const SESSION_KEY = 'quiz-orbit-host-oss-1';
const EDIT_KEY = 'quiz-orbit-questions-oss-1';
let questions = [], connection = null, session = null, currentState = null, offset = 0, reconnectTimer = null;
let lastPresentedPhase = '', revealTimers = [];
function clearRevealTimers(){revealTimers.forEach(clearTimeout);revealTimers=[];$('revealCurtain').hidden=true;}
function soundLabel(){const b=$('soundToggle'); b.textContent=quizAudio.enabled?'♫ SOUND ON':'♫ SOUND OFF';b.classList.toggle('muted',!quizAudio.enabled);b.setAttribute('aria-pressed',String(quizAudio.enabled));}
$('soundToggle').addEventListener('click',()=>{quizAudio.toggle();soundLabel();});
soundLabel();
function announceLeaderboard(){
  clearRevealTimers();
  const section=$('leaderSection');
  section.classList.add('suspense');
  $('revealCurtain').hidden=false;
  $('curtainCounter').textContent='DRUMROLL…';
  $('drumrollCopy').textContent='DRUMROLL…';
  quizAudio.drumroll();
  const text=['3','2','1','AND THE LEADERS ARE…'];
  [450,1070,1690,2440].forEach((ms,i)=>revealTimers.push(setTimeout(()=>{
    if(currentState?.phase!=='reveal')return;
    $('drumrollCopy').textContent=text[i];
    $('curtainCounter').textContent=text[i];
    if(i===3){section.classList.remove('suspense');$('revealCurtain').hidden=true;section.scrollIntoView({behavior:'smooth',block:'start'});}
  },ms)));
}

// Teacher can ALWAYS override the network address — the QR is built from exactly this field.
const JOIN_BASE_KEY = 'quiz-orbit-phone-base-oss-1';
let joinBaseUrl = localStorage.getItem(JOIN_BASE_KEY) || '';
function safePhoneBase(raw){
  const u = new URL(raw.trim());
  if(!['http:','https:'].includes(u.protocol) || u.username || u.password || u.pathname !== '/' || u.search || u.hash)
    throw Error('Use only an address like http://192.168.1.105:8765');
  if(['localhost','127.0.0.1','::1','[::1]'].includes(u.hostname.toLowerCase()))
    throw Error('localhost is this Mac, not the students’ phones. Enter your Mac Wi-Fi IP.');
  return u.origin;
}
function refreshJoinLink(){
  if (!currentState || currentState.phase !== 'lobby') return;
  if(!joinBaseUrl || /localhost|127\.0\.0\.1/.test(joinBaseUrl)){
    $('joinLink').textContent='SET MAC WI-FI IP ABOVE';
    $('qr').removeAttribute('src');
    $('qr').alt='Set Mac Wi-Fi IP to generate QR code';
    return;
  }
  const url = joinBaseUrl + '/play/' + currentState.pin;
  $('joinLink').textContent = url;
  $('joinAddress').value = joinBaseUrl;
  // Use the same teacher-selected URL for both link AND QR, not the host page's localhost.
  const qrSrc = '/api/qr/' + currentState.pin + '?base_url=' + encodeURIComponent(joinBaseUrl);
  if($('qr').dataset.src !== qrSrc){
    $('qr').dataset.src=qrSrc;
    $('qr').src=qrSrc;
  }
}
async function loadPhoneJoinAddress(){
  $('buildLabel').textContent='BUILD 1.0 · OPEN SOURCE · PORT 8765';
  try {
    const r = await fetch('/api/network', {cache:'no-store'});
    if(!r.ok) throw Error('Server connection failed');
    const data = await r.json();
    if(data.build !== 'ORBIT-1.0-OSS'){
      $('joinNetworkStatus').textContent='OLD SERVER DETECTED. Stop it (Ctrl+C) and start the new downloaded folder.';
      return;
    }
    // A public URL supplied by the server must supersede an old saved LAN IP.
    if(data.source === 'configured' || (!joinBaseUrl && data.source !== 'unavailable')){
      try {
        joinBaseUrl = safePhoneBase(data.baseUrl);
        localStorage.setItem(JOIN_BASE_KEY, joinBaseUrl);
      } catch(_){}
    }
    $('joinAddress').value=joinBaseUrl;
    $('joinNetworkStatus').textContent=joinBaseUrl
      ? 'Check this IP against Terminal, then scan the QR. Lecturer may stay on localhost.'
      : 'Enter your Mac Wi-Fi IP above to generate the phone QR code.';
  } catch(err){
    $('joinNetworkStatus').textContent='Could not read network settings: '+err.message;
  }
  refreshJoinLink();
}
$('applyJoinAddress').addEventListener('click',()=>{
  try{
    joinBaseUrl=safePhoneBase($('joinAddress').value);
    localStorage.setItem(JOIN_BASE_KEY,joinBaseUrl);
    $('joinNetworkStatus').textContent='QR updated: students will open '+joinBaseUrl;
    refreshJoinLink();
  }catch(err){$('joinNetworkStatus').textContent=err.message;}
});
$('joinAddress').addEventListener('keydown',e=>{if(e.key==='Enter')$('applyJoinAddress').click();});

function saveQuestions(){ localStorage.setItem(EDIT_KEY, JSON.stringify(questions)); $('questionCount').textContent=questions.length; }
function blankQuestion(){ return {question:'Your new question?',choices:['Answer A','Answer B','Answer C','Answer D'],correct:0,seconds:20}; }
function renderEditor(){
  $('editor').innerHTML = questions.map((q,i) => `<article class="panel quiz-edit" data-index="${i}">
    <div class="edit-heading"><span class="eyebrow">ROUND ${String(i+1).padStart(2,'0')}</span><button class="remove" data-remove="${i}" ${questions.length===1?'disabled':''}>REMOVE ×</button></div>
    <label>Question</label><input class="q-input" data-field="question" value="${esc(q.question)}" maxlength="300" required>
    <div class="choices-edit">${q.choices.map((choice,k)=>`<label class="choice-edit"><input type="radio" name="correct${i}" value="${k}" ${q.correct===k?'checked':''} title="Mark answer as correct"><span class="letter">${letters[k]}</span><input type="text" data-choice="${k}" value="${esc(choice)}" maxlength="150" aria-label="Answer ${letters[k]}"></label>`).join('')}</div>
    <div class="quiz-foot"><label style="margin:0">ROUND TIMER</label><select data-field="seconds">${[10,15,20,30,45,60].map(s=>`<option value="${s}" ${q.seconds===s?'selected':''}>${s} seconds</option>`).join('')}</select><span class="hint" style="margin:0">Choose the correct answer using its circle</span></div>
  </article>`).join('');
  $('questionCount').textContent=questions.length;
}
$('editor').addEventListener('input',event=>{
  const card=event.target.closest('[data-index]');if(!card)return;
  const i=Number(card.dataset.index),field=event.target.dataset.field,choice=event.target.dataset.choice;
  if(field==='question') questions[i].question=event.target.value;
  else if(choice!==undefined) questions[i].choices[Number(choice)]=event.target.value;
  saveQuestions();
});
$('editor').addEventListener('change',event=>{
  const card=event.target.closest('[data-index]');if(!card)return;
  const i=Number(card.dataset.index);
  if(event.target.type==='radio')questions[i].correct=Number(event.target.value);
  if(event.target.dataset.field==='seconds')questions[i].seconds=Number(event.target.value);
  saveQuestions();
});
$('editor').addEventListener('click',event=>{
  const btn=event.target.closest('[data-remove]');if(!btn)return;
  if(questions.length<=1)return;
  questions.splice(Number(btn.dataset.remove),1);saveQuestions();renderEditor();
});
function addQuestion(){if(questions.length>=100)return alert('Maximum 100 questions per quiz.');questions.push(blankQuestion());saveQuestions();renderEditor();}
$('addQuestion').addEventListener('click',addQuestion);
$('addBottom').addEventListener('click',addQuestion);
$('fullscreen').addEventListener('click',()=>{if(!document.fullscreenElement)document.documentElement.requestFullscreen?.();else document.exitFullscreen?.();});
async function load(){
  try {
    questions=JSON.parse(localStorage.getItem(EDIT_KEY)||'null');
    if(!Array.isArray(questions)||!questions.length)questions=[blankQuestion()];
  }catch{questions=[blankQuestion()];}
  renderEditor();
  try{session=JSON.parse(localStorage.getItem(SESSION_KEY)||'null');}catch{}
  if(session?.pin && session?.hostToken){showLive();connect();}
}
async function loadPrivateQuestionBank(){
  const passcode=$('hostPass').value;
  if(!passcode){createError('Enter the lecturer passcode to load your question bank.');return;}
  try{
    const r=await fetch('/api/questions', {headers:{'X-Host-Passcode':passcode}, cache:'no-store'});
    if(!r.ok)throw Error(r.status===403?'Incorrect lecturer passcode':'Could not load questions');
    questions=await r.json();saveQuestions();renderEditor();
    createError('Question bank loaded ('+questions.length+' questions).');
  }catch(err){createError(err.message);}
}
$('loadQuestionBank').addEventListener('click',loadPrivateQuestionBank);

function showLive(){$('setup').hidden=true;$('live').hidden=false;}
function createError(msg){$('setupError').textContent=msg;}
$('createGame').addEventListener('click',async()=>{
  const btn=$('createGame');createError('');
  if(questions.some(q=>!q.question?.trim()||q.choices?.length!==4||q.choices.some(x=>!x?.trim())))return createError('Fill in every question and its four answers.');
  btn.disabled=true;btn.textContent='CREATING…';
  try{
    const r=await fetch('/api/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({questions,passcode:$('hostPass').value})});
    const data=await r.json();if(!r.ok)throw Error(data.detail||'Could not create game');
    session={pin:data.pin,hostToken:data.hostToken};localStorage.setItem(SESSION_KEY,JSON.stringify(session));showLive();connect();
  }catch(err){createError(err.message);}finally{btn.disabled=false;btn.innerHTML='CREATE LIVE GAME <span>↗</span>';}
});
function send(type){if(connection?.readyState===WebSocket.OPEN)connection.send(JSON.stringify({type}));}
$('startGame').onclick=()=>{quizAudio.getContext();send('next');};
$('nextButton').onclick=()=>{quizAudio.getContext();send('next');};
$('revealButton').onclick=()=>{quizAudio.getContext();send('reveal');};
$('endButton').onclick=()=>{if(confirm('End this game and show the final podium?'))send('end');};
function resetGame(){clearTimeout(reconnectTimer);session=null;localStorage.removeItem(SESSION_KEY);if(connection){connection.onclose=null;connection.close();}location.href='/host';}
$('newGame').onclick=resetGame;
$('resetGame').onclick=()=>{if(confirm('Leave this live session? Your questions will remain saved.'))resetGame();};
$('copyLink').onclick=async()=>{const text=$('joinLink').textContent;try{await navigator.clipboard.writeText(text);$('copyLink').textContent='COPIED ✓';setTimeout(()=>$('copyLink').textContent='COPY',1700);}catch{prompt('Copy link:',text);}};
function connect(){
  clearTimeout(reconnectTimer);
  const scheme=location.protocol==='https:'?'wss:':'ws:';
  connection=new WebSocket(`${scheme}//${location.host}/ws/${session.pin}?role=host&token=${encodeURIComponent(session.hostToken)}`);
  $('connectionStatus').textContent='● Connecting…';
  connection.onopen=()=>{$('connectionStatus').textContent='● Connected / LIVE';};
  connection.onmessage=ev=>{try{renderState(JSON.parse(ev.data));}catch(err){console.error(err);}};
  connection.onclose=ev=>{$('connectionStatus').textContent='● Disconnected — reconnecting…';if(ev.code===1008){localStorage.removeItem(SESSION_KEY);session=null;$('live').hidden=true;$('setup').hidden=false;createError('The previous classroom session has expired. Your questions are saved — create a fresh game.');return;}reconnectTimer=setTimeout(connect,1800);};
}
function renderState(s){
  currentState=s;offset=s.serverNow-Date.now();
  const phaseId=`${s.pin}:${s.index}:${s.phase}`;
  const newPhase=phaseId!==lastPresentedPhase;
  if(newPhase){clearRevealTimers();if(s.phase!=='reveal')$('leaderSection').classList.remove('suspense');lastPresentedPhase=phaseId;quizAudio.resetTicks();}
  $('playerCount').textContent=s.playerCount;
  $('answeredCount').textContent=s.answeredCount;
  $('progressCount').textContent=`${Math.max(0,s.index+1)}/${s.total}`;
  $('lobby').hidden=s.phase!=='lobby';$('round').hidden=!['question','reveal'].includes(s.phase);$('finished').hidden=s.phase!=='finished';
  if(s.phase==='lobby'){
    $('liveTitle').innerHTML='The room is <em>yours.</em>';
    $('gamePin').textContent=s.pin;
    refreshJoinLink();
    $('nicknames').innerHTML=s.players?.length?s.players.map(p=>`<span class="pet-name">${alienMarkup(p.avatar)} ${esc(p.name)}</span>`).join(''):'<span class="muted">Awaiting your first player…</span>';
    $('startGame').disabled=s.playerCount===0;
  }else if(['question','reveal'].includes(s.phase)){
    const revealing=s.phase==='reveal',q=s.current;
    $('liveTitle').innerHTML=revealing?'Results are <em>in.</em>':'Eyes on the <em>clock.</em>';
    $('roundNumber').textContent=`QUESTION ${s.index+1} / ${s.total}`;
    $('questionText').textContent=q.question;
    $('hostChoices').innerHTML=q.choices.map((choice,i)=>`<div class="answer-tile ${revealing?(i===q.correct?'correct':'dim'):''}"><span class="letter">${letters[i]}</span>${esc(choice)}</div>`).join('');
    $('roundStatus').textContent=revealing?`${s.answeredCount} of ${s.playerCount} answered · Answer: ${letters[q.correct]}`:`${s.answeredCount} of ${s.playerCount} answers locked`;
    $('revealButton').hidden=revealing;$('nextButton').hidden=!revealing;
    $('nextButton').innerHTML=s.index+1===s.total?'SHOW PODIUM <span>✦</span>':'NEXT ROUND <span>→</span>';
    $('barArea').hidden=!revealing;
    if(revealing){const max=Math.max(1,...s.counts);$('barArea').innerHTML=s.counts.map((n,i)=>`<div class="bar-row"><b>${letters[i]}</b><div class="bar-track"><div class="bar-fill" style="width:${n/max*100}%"></div></div><b>${n}</b></div>`).join('');}
    $('leaderSection').hidden=!revealing;
    if(revealing){$('leaderRows').innerHTML=s.leaderboard.map((p,i)=>leaderRow(p,i)).join('');if(newPhase)announceLeaderboard();}
  }else if(s.phase==='finished'){
    if(newPhase)quizAudio.finish();
    $('liveTitle').innerHTML='Mission <em>complete.</em>';
    $('finalRows').innerHTML=s.leaderboard.slice(0,10).map((p,i)=>leaderRow(p,i)).join('')||'<p>No scores recorded.</p>';
  }
  updateClock();
}
function leaderRow(p,i){return `<div class="leader-row"><span class="rank">${i===0?'🥇':i===1?'🥈':i===2?'🥉':'#'+(i+1)}</span><span class="person">${alienMarkup(p.avatar)} ${esc(p.name)}</span><span class="score">${p.score.toLocaleString()} pts</span></div>`;}
function updateClock(){
  if(!currentState)return;const s=currentState;
  if(s.phase!=='question'){$('timer').textContent='—';return;}
  const remain=Math.max(0,(s.deadline-(Date.now()+offset))/1000);
  const left=Math.ceil(remain); $('timer').textContent=left;
  $('timeFill').style.width=(100*Math.min(1,remain/s.current.seconds))+'%';
  $('timeFill').classList.toggle('running-out',left<=5);
  quizAudio.tick(left,s.index);
}
setInterval(updateClock,150);loadPhoneJoinAddress();load();
