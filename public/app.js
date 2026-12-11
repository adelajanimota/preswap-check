// preswap-check frontend — plain JavaScript, no framework.
// Talks only to our own server (/api/check). The CoinGecko key never
// reaches the browser.
'use strict';

const form = document.getElementById('checkForm');
const addressInput = document.getElementById('address');
const checkBtn = document.getElementById('checkBtn');
const demoBtn = document.getElementById('demoBtn');
const formError = document.getElementById('formError');
const results = document.getElementById('results');
const mockBanner = document.getElementById('mockBanner');

const VERDICT_COPY = {
  SAFE: { label: 'Looks OK', cls: 'safe' },
  CAUTION: { label: 'Be careful', cls: 'caution' },
  AVOID: { label: 'Avoid this one', cls: 'avoid' },
};

function fmtUsd(n) {
  if (n == null || !Number.isFinite(n)) return 'Unknown';
  if (n >= 1_000_000) return '$' + (n / 1_000_000).toFixed(2) + 'M';
  if (n >= 1_000) return '$' + (n / 1_000).toFixed(1) + 'K';
  return '$' + Math.round(n).toLocaleString();
}

function fmtAge(hours) {
  if (hours == null || !Number.isFinite(hours)) return 'Unknown';
  if (hours < 1) return Math.round(hours * 60) + ' minutes';
  if (hours < 24) return hours.toFixed(1) + ' hours';
  return (hours / 24).toFixed(1) + ' days';
}

function fmtAuthority(value, what) {
  // CoinGecko returns 'yes' / 'no' / null for mint and freeze authority.
  if (value === 'yes') return `Still on — the team can ${what}.`;
  if (value === 'no') return 'Off — the team gave it up.';
  return 'Unknown — we could not confirm this.';
}

function shortAddr(addr) {
  return addr ? addr.slice(0, 4) + '…' + addr.slice(-4) : '—';
}

function render(data) {
  const f = data.facts;
  const v = VERDICT_COPY[data.verdict] || VERDICT_COPY.CAUTION;

  mockBanner.hidden = !data.mock;

  const badge = document.getElementById('verdictBadge');
  badge.textContent = v.label;
  badge.className = 'verdict ' + v.cls;

  document.getElementById('verdictSummary').textContent = data.summary;
  document.getElementById('tokenTitle').textContent =
    (f.name || 'Unknown token') + (f.symbol ? ` (${f.symbol})` : '');

  const reasonsEl = document.getElementById('reasons');
  reasonsEl.innerHTML = '';
  if (data.reasons && data.reasons.length) {
    for (const r of data.reasons) {
      const li = document.createElement('li');
      li.textContent = r;
      reasonsEl.appendChild(li);
    }
  } else {
    const li = document.createElement('li');
    li.textContent = 'No red flags found in the checks below.';
    reasonsEl.appendChild(li);
  }

  const factsEl = document.getElementById('facts');
  factsEl.innerHTML = '';
  const rows = [
    ['Price', f.priceUsd != null ? '$' + f.priceUsd : 'Unknown'],
    ['Value of all tokens (FDV)', fmtUsd(f.fdvUsd)],
    ['Money in the trading pool', fmtUsd(f.liquidityUsd)],
    ['Pool age', fmtAge(f.poolAgeHours)],
    ['Trading place', f.poolDex || 'Unknown'],
    ['Can the team print more tokens?', fmtAuthority(f.mintAuthority, 'create new tokens')],
    ['Can the team freeze tokens?', fmtAuthority(f.freezeAuthority, 'freeze your tokens')],
    ['Honeypot?', f.isHoneypot === true ? 'Looks like one — people may not be able to sell.' : f.isHoneypot === false ? 'No sign of one.' : 'Unknown'],
    ['Trust score (CoinGecko, out of 100)', f.gtScore != null ? String(Math.round(f.gtScore)) : 'Unknown'],
    ['Top 10 holders own', f.top10Pct != null ? f.top10Pct.toFixed(1) + '% of all tokens' : 'Unknown'],
    ['Total holders', f.holderCount != null ? Number(f.holderCount).toLocaleString() : 'Unknown'],
    ['Recent selling', f.sellSharePct != null ? f.sellSharePct.toFixed(0) + '% of recent trading was selling' : 'Unknown'],
    ['Trading in the last 24 hours', fmtUsd(f.volume24hUsd)],
  ];
  for (const [term, value] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    factsEl.append(dt, dd);
  }

  const holdersEl = document.getElementById('holders');
  holdersEl.innerHTML = '';
  if (f.topHolders && f.topHolders.length) {
    for (const h of f.topHolders) {
      const li = document.createElement('li');
      li.textContent = `${shortAddr(h.address)} — ${h.percentage.toFixed(1)}%` +
        (h.valueUsd != null ? ` (${fmtUsd(h.valueUsd)})` : '');
      holdersEl.appendChild(li);
    }
  } else {
    const li = document.createElement('li');
    li.textContent = 'Holder data was not available for this token.';
    holdersEl.appendChild(li);
  }

  const failedNote = document.getElementById('failedNote');
  if (data.failedEndpoints && data.failedEndpoints.length) {
    failedNote.hidden = false;
    failedNote.textContent = 'Some checks did not load (' + data.failedEndpoints.join(', ') +
      '), so this result is partial. Treat it with extra care.';
  } else {
    failedNote.hidden = true;
  }

  results.hidden = false;
  results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runCheck(address) {
  formError.hidden = true;
  results.hidden = true;
  checkBtn.disabled = true;
  checkBtn.textContent = 'Checking…';
  try {
    const res = await fetch('/api/check?address=' + encodeURIComponent(address));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Check failed. Try again.');
    render(data);
  } catch (err) {
    formError.textContent = err.message || 'Something went wrong. Try again.';
    formError.hidden = false;
  } finally {
    checkBtn.disabled = false;
    checkBtn.textContent = 'Check';
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const address = addressInput.value.trim();
  if (!address) return;
  runCheck(address);
});

// Demo button fills the token address used in CoinGecko's own docs examples
// and runs a check. In mock mode the result is labelled demo data.
demoBtn.addEventListener('click', () => {
  addressInput.value = 'Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump';
  runCheck(addressInput.value);
});
