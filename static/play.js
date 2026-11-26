const $=id=>document.getElementById(id);
const letters=['A','B','C','D'];
const esc=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pin=location.pathname.split('/').filter(Boolean).at(-1);
const STORAGE_KEY='quiz-orbit-player-'+pin;
let me=null,ws=null,state=null,clockOffset=0,lastIndex=-1,lastCelebrated=-1,reconnectTimer=null;
let chosenAlien=localStorage.getItem('orbit-alien-choice')||'moss';
if(!QUIZ_ALIENS.some(a=>a.id===chosenAlien))chosenAlien='moss';
function selectAlien(id){chosenAlien=alienInfo(id).id;localStorage.setItem('orbit-alien-choice',chosenAlien);
  document.querySelectorAll('#avatarOptions button').forEach(b=>b.setAttribute('aria-checked',String(b.dataset.alien===chosenAlien)));}
$('avatarOptions').innerHTML=QUIZ_ALIENS.map(a=>`<button type="button" role="radio" data-alien="${a.id}" class="avatar-option" aria-checked="${a.id===chosenAlien}" aria-label="Choose ${a.name}">${alienMarkup(a.id)}<span>${a.name}</span></button>`).join('');
$('avatarOptions').addEventListener('click',ev=>{const b=ev.target.closest('[data-alien]');if(b)selectAlien(b.dataset.alien);});

$('pinLabel').textContent='ROOM '+pin;
function show(id){['joinScreen','waitScreen','questionScreen','revealScreen','finishScreen'].forEach(x=>$(x).hidden=x!==id);}
function error(text){$('joinError').textContent=text;}
$('joinForm').addEventListener('submit',async ev=>{ev.preventDefault();const name=$('nickname').value.trim();if(!name)return;await join(name);});
async function join(name,token=''){
  error('');
  try{
    const r=await fetch('/api/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin,name,token,avatar:chosenAlien})});
    const data=await r.json();if(!r.ok)throw Error(data.detail||'Could not join game');
    me={token:data.token,name:data.name,avatar:data.avatar||chosenAlien};chosenAlien=me.avatar;localStorage.setItem(STORAGE_KEY,JSON.stringify(me));show('waitScreen');connect();
  }catch(err){show('joinScreen');error(err.message);}
}
function connect(){
  if(!me)return;
  clearTimeout(reconnectTimer);
  const scheme=location.protocol==='https:'?'wss:':'ws:';
  ws=new WebSocket(`${scheme}//${location.host}/ws/${pin}?role=player&token=${encodeURIComponent(me.token)}`);
  $('playConnection').textContent='● Connecting…';
  ws.onopen=()=>{$('playConnection').textContent='● CONNECTED';};
  ws.onmessage=ev=>{try{render(JSON.parse(ev.data));}catch(e){console.error(e);}};
  ws.onclose=ev=>{$('playConnection').textContent='● Reconnecting…';if(ev.code===1008){$('playConnection').textContent='Session expired. Return to the home page.';return;}reconnectTimer=setTimeout(connect,1800);};
}
function answer(option){
  if(!state||state.phase!=='question'||state.me.answer!=null||!ws||ws.readyState!==WebSocket.OPEN)return;
  if(Date.now()+clockOffset>=state.deadline)return;
  ws.send(JSON.stringify({type:'answer',option}));
  // Instant visual feedback; the server remains authoritative.
  document.querySelectorAll('#playChoices button').forEach((button,i)=>{button.disabled=true;button.classList.toggle('selected',i===option);});
  $('answerMessage').hidden=false;
}
function render(s){
  const prev=state;state=s;clockOffset=s.serverNow-Date.now();
  if(s.me?.avatar && chosenAlien!==s.me.avatar){chosenAlien=s.me.avatar;selectAlien(chosenAlien);}
  if(s.phase==='lobby'){
    $('waitAvatar').innerHTML=alienMarkup(s.me.avatar);
    show('waitScreen');$('waitName').textContent=`${s.me.name}, you're ready. Waiting for your lecturer to launch…`;
  }else if(s.phase==='question'){
    show('questionScreen');
    const changed=lastIndex!==s.index;lastIndex=s.index;
    if(changed){
      $('playRound').textContent=`ROUND ${s.index+1} / ${s.total}`;
      $('playQuestionText').textContent=s.current.question;
      $('playChoices').innerHTML=s.current.choices.map((choice,i)=>`<button type="button" class="answer-tile" data-option="${i}"><span class="letter">${letters[i]}</span>${esc(choice)}</button>`).join('');
      $('playChoices').querySelectorAll('button').forEach(btn=>btn.addEventListener('click',()=>answer(Number(btn.dataset.option))));
      $('answerMessage').hidden=true;
    }
    if(s.me.answer!=null){
      document.querySelectorAll('#playChoices button').forEach((btn,i)=>{btn.disabled=true;btn.classList.toggle('selected',i===s.me.answer);});
      $('answerMessage').hidden=false;
    }
  }else if(s.phase==='reveal'){
    $('resultAvatar').innerHTML=alienMarkup(s.me.avatar);
    show('revealScreen');
    const answered=s.me.answer,correct=s.current.correct,won=answered===correct;
    const missed=answered==null;
    $('resultOrb').className='result-orb'+(won?'':missed?' missed':' wrong');
    $('resultOrb').textContent=won?'✓':missed?'⌛':'×';
    $('resultLabel').textContent=won?'CORRECT ANSWER':missed?'TIME EXPIRED':'NOT THIS TIME';
    $('resultTitle').textContent=won?['Nailed it!','Brilliant shot!','You legend!'][s.index%3]:missed?'The clock won.':'Next one’s yours.';
    $('pointsEarned').textContent='+'+s.me.gain.toLocaleString();
    $('totalScore').textContent=s.me.score.toLocaleString();
    $('rankScore').textContent='#'+s.me.rank;
    $('streakScore').textContent=s.me.streak+' 🔥';
    if(won&&lastCelebrated!==s.index){lastCelebrated=s.index;confetti();}
  }else if(s.phase==='finished'){
    $('finalAvatar').innerHTML=alienMarkup(s.me.avatar);
    show('finishScreen');
    $('finalScore').textContent=s.me.score.toLocaleString();
    $('finalRank').textContent='#'+s.me.rank;
    $('playerLeaders').innerHTML=s.leaderboard.map((p,i)=>`<div class="leader-row"><span class="rank">${i===0?'🥇':i===1?'🥈':i===2?'🥉':'#'+(i+1)}</span><span class="person">${alienMarkup(p.avatar)} ${esc(p.name)}</span><span class="score">${p.score.toLocaleString()}</span></div>`).join('');
  }
  updateClock();
}
function updateClock(){if(!state||state.phase!=='question')return;const secs=Math.max(0,Math.ceil((state.deadline-Date.now()-clockOffset)/1000));$('playTimer').textContent=secs+'s';$('playTimer').classList.toggle('urgent',secs<=5);}
setInterval(updateClock,160);
function confetti(){
  const colors=['#76f6d3','#b3a0ff','#ffcd76','#fc89ad','#75b9ff'];
  for(let i=0;i<32;i++){
    const node=document.createElement('span');node.style.cssText=`position:fixed;z-index:100;pointer-events:none;left:${Math.random()*100}vw;top:-25px;width:${5+Math.random()*8}px;height:${5+Math.random()*10}px;background:${colors[i%colors.length]};transform:rotate(${Math.random()*360}deg);border-radius:2px;`;
    document.body.appendChild(node);
    node.animate([{transform:'translateY(0) rotate(0)',opacity:1},{transform:`translateY(110vh) rotate(${600+Math.random()*500}deg)`,opacity:0}],{duration:1900+Math.random()*1700,easing:'ease-in',fill:'forwards'}).onfinish=()=>node.remove();
  }
}
try{const previous=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');if(previous?.token&&previous?.name){show('waitScreen');join(previous.name,previous.token);}else show('joinScreen');}catch{show('joinScreen');}
