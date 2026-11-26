document.querySelector('#go').addEventListener('submit', e => {
  e.preventDefault();
  const p = document.querySelector('#pin').value.replace(/\D/g, '');
  if (p.length === 6) location.href = '/play/' + p;
});
