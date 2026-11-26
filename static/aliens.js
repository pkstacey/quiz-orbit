// Original Quiz Orbit furry friend mascots; available locally and offline.
const QUIZ_ALIENS = [
  {id:'moss',name:'Moss'},
  {id:'plum',name:'Plum'},
  {id:'peach',name:'Peach'},
  {id:'nova',name:'Nova'},
  {id:'bloo',name:'Bloo'},
  {id:'tango',name:'Tango'},
  {id:'lumi',name:'Lumi'},  
  {id:'fizz',name:'Fizz'}
];
function alienInfo(id){ return QUIZ_ALIENS.find(a=>a.id===id) || QUIZ_ALIENS[0]; }
function alienMarkup(id,extraClass=''){
  const a=alienInfo(id);
  return `<img class="alien-avatar ${extraClass}" src="/static/avatars/${a.id}.svg" alt="${a.name}, fluffy space friend" width="54" height="54" draggable="false">`;
}
