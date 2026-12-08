'use strict';
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const DEFAULT_PLACE = { name: 'Бишкек', country: 'Кыргызстан', latitude: 42.8746, longitude: 74.5698 };

const $ = (s) => document.querySelector(s);
let unit = 'C';   // текущая единица
let place = null; // выбранный город
let wx = null;    // последний ответ API (всегда в °C)

/* ---------- Иконки (SVG, градиенты заданы в index.html) ---------- */
const P = {
  sun: '<circle cx="50" cy="50" r="19" fill="url(#gSun)"/><circle cx="50" cy="50" r="29" fill="none" stroke="#ffc93c" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 14.18"/>',
  moon: '<path d="M62 24a28 28 0 1 0 14 48A24 24 0 0 1 62 24z" fill="url(#gMoon)"/>',
  cloud: '<path d="M30 70a14 14 0 0 1 2-28 20 20 0 0 1 38-4 16 16 0 0 1 2 32z" fill="url(#gCloud)"/>',
  rain: '<path d="M38 76l-3 9M51 76l-3 9M64 76l-3 9" stroke="#5ec8ff" stroke-width="4" stroke-linecap="round"/>',
  snow: '<g fill="#fff"><circle cx="38" cy="80" r="3.2"/><circle cx="51" cy="86" r="3.2"/><circle cx="64" cy="80" r="3.2"/></g>',
  fog: '<path d="M28 80h44M36 88h28" stroke="#dfe7ff" stroke-width="4" stroke-linecap="round" opacity=".7"/>',
  bolt: '<path d="M53 62l-9 15h8l-5 14 15-19h-9l5-10z" fill="#ffd23f"/>',
};
const svg = (inner) => `<svg viewBox="0 0 100 100" aria-hidden="true">${inner}</svg>`;
const up = (s) => `<g transform="translate(0,-8)">${s}</g>`;
const sunBack = '<g transform="translate(-14,-12) scale(.8)">' + P.sun + '</g>';

/* Коды WMO → описание + иконка */
function describe(code, isDay = 1) {
  if (code === 0) return { t: 'Ясно', i: svg(isDay ? P.sun : P.moon) };
  if (code <= 2) return { t: 'Переменная облачность', i: svg((isDay ? sunBack : '') + P.cloud) };
  if (code === 3) return { t: 'Пасмурно', i: svg(P.cloud) };
  if (code <= 48) return { t: 'Туман', i: svg(up(P.cloud) + P.fog) };
  if (code <= 57) return { t: 'Морось', i: svg(up(P.cloud) + P.rain) };
  if (code <= 67 || (code >= 80 && code <= 82)) return { t: 'Дождь', i: svg(up(P.cloud) + P.rain) };
  if (code <= 77 || code === 85 || code === 86) return { t: 'Снег', i: svg(up(P.cloud) + P.snow) };
  return { t: 'Гроза', i: svg(up(P.cloud) + P.bolt) };
}

/* ---------- Open-Meteo API ---------- */
async function geocode(name) {
  const url = `${GEO_URL}?name=${encodeURIComponent(name)}&count=5&language=ru&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Не удалось выполнить поиск города');
  return (await res.json()).results || [];
}

async function fetchWeather(p) {
  const params = new URLSearchParams({
    latitude: p.latitude,
    longitude: p.longitude,
    current: 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: 4,
  });
  const res = await fetch(`${FORECAST_URL}?${params}`);
  if (!res.ok) throw new Error('Не удалось получить прогноз');
  return res.json();
}

/* ---------- Отображение ---------- */
const conv = (c) => Math.round(unit === 'C' ? c : (c * 9) / 5 + 32);
const setStatus = (msg, err = false) => {
  const el = $('#status');
  el.textContent = msg;
  el.classList.toggle('err', err);
};

function render() {
  if (!wx) return;
  const c = wx.current, d = wx.daily;
  const info = describe(c.weather_code, c.is_day);
  const label = [place.name, place.country].filter(Boolean).join(' – ');

  $('#city').textContent = label;
  $('#temp').textContent = conv(c.temperature_2m);
  $('#icon').innerHTML = info.i;
  $('#desc').textContent = info.t;
  $('#precip').textContent = `${d.precipitation_probability_max[0] ?? 0}%`;
  $('#hum').textContent = `${c.relative_humidity_2m}%`;
  $('#wind').textContent = `${Math.round(c.wind_speed_10m)} км/ч`;
  $('#hl').textContent = `H:${conv(d.temperature_2m_max[0])}° L:${conv(d.temperature_2m_min[0])}°`;

  $('#days').innerHTML = d.time.map((date, i) => {
    const name = i === 0 ? 'Сегодня' : new Date(date + 'T12:00').toLocaleDateString('ru', { weekday: 'long' });
    return `<article class="card">
      <div class="row"><span class="t">${conv(d.temperature_2m_max[i])}°</span><span class="ic">${describe(d.weather_code[i]).i}</span></div>
      <span class="lh">H:${conv(d.temperature_2m_max[i])}° L:${conv(d.temperature_2m_min[i])}°</span>
      <span class="dn">${name}</span>
      <span class="cn">${place.name}</span>
    </article>`;
  }).join('');
}

async function loadPlace(p) {
  place = p;
  setStatus('Загрузка…');
  try {
    wx = await fetchWeather(p);
    render();
    setStatus('');
    try { localStorage.setItem('wx-place', JSON.stringify(p)); } catch (_) {}
  } catch (e) {
    setStatus(e.message + '. Проверьте подключение к интернету.', true);
  }
}

/* ---------- Поиск + подсказки ---------- */
const input = $('#q'), list = $('#suggest');
let timer;

function showSuggest(results) {
  list.innerHTML = results.map((r, i) =>
    `<li tabindex="0" data-i="${i}">${r.name} <small>${[r.admin1, r.country].filter(Boolean).join(', ')}</small></li>`).join('');
  list.hidden = !results.length;
  list._data = results;
}
const pick = (r) => {
  list.hidden = true;
  input.value = '';
  loadPlace({ name: r.name, country: r.country, latitude: r.latitude, longitude: r.longitude });
};

input.addEventListener('input', () => {
  clearTimeout(timer);
  const v = input.value.trim();
  if (v.length < 2) return showSuggest([]);
  timer = setTimeout(async () => {
    try { showSuggest(await geocode(v)); } catch (_) { showSuggest([]); }
  }, 300);
});

list.addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (li) pick(list._data[li.dataset.i]);
});
list.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('li')) pick(list._data[e.target.dataset.i]);
});

$('#search').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = input.value.trim();
  if (!v) return;
  setStatus('Ищем город…');
  try {
    const res = await geocode(v);
    if (!res.length) return setStatus(`Город «${v}» не найден. Проверьте написание.`, true);
    pick(res[0]);
  } catch (err) { setStatus(err.message, true); }
});
document.addEventListener('click', (e) => { if (!e.target.closest('#search')) list.hidden = true; });

/* ---------- Переключатель °C / °F ---------- */
document.querySelectorAll('.unit button').forEach((b) =>
  b.addEventListener('click', () => {
    unit = b.dataset.unit;
    document.querySelectorAll('.unit button').forEach((x) => x.classList.toggle('on', x === b));
    render();
  }));

/* ---------- Старт ---------- */
let saved = null;
try { saved = JSON.parse(localStorage.getItem('wx-place')); } catch (_) {}
loadPlace(saved || DEFAULT_PLACE);
