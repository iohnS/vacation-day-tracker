function days_(n) {
  const value = Number(n.toFixed(2));
  return value + (Math.abs(value) === 1 ? ' day' : ' days');
}

function format_(template, ...values) {
  return template.replace(/\{(\d+)\}/g, (_, index) => String(values[index]));
}

function dateLabel_(iso) {
  const month = TEXT.months[Number(iso.slice(5, 7)) - 1];
  return Number(iso.slice(8)) + ' ' + month + ' ' + iso.slice(0, 4);
}
