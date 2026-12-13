import { createApi } from '/js/api.js';
import { bootProtectedPage, initIcons } from '/js/app-common.js';
import {
  formatFunds,
  getRankAtIndex,
  getSortedTeamFunds,
  getTeamFundsSummary,
  getPaymentHistory,
  formatContributionPercentage,
} from '/js/team-funds.js';
import { renderPayPanel } from '/js/pay-panel.js';


function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function formatPaidAt(paidAt) {
  const date = new Date(paidAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatMonth(paidAt) {
  const date = new Date(paidAt);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}


async function renderGrowthChart(user, history, total) {
  const chart = document.getElementById('fundChart');
  const collected = document.getElementById('leaderboardTotalFunds');
  const balance = document.getElementById('fundBalance');
  const spent = document.getElementById('fundSpent');
  const pounds = pence => formatFunds(pence / 100);
  const gross = Math.round(total * 100);
  collected.textContent = pounds(gross);

  let spending;
  try {
    spending = await createApi(user)('/api/disbursements');
    if (!Number.isInteger(spending.totalSpentPence) || !Array.isArray(spending.items)) throw new Error();
  } catch {
    spent.textContent = 'Spending unavailable. Refresh to check the balance.';
    return;
  }
  const net = gross - spending.totalSpentPence;
  balance.textContent = pounds(net);
  spent.textContent = pounds(spending.totalSpentPence) + ' spent on team activities';
  chart.setAttribute('aria-label', 'Total collected ' + pounds(gross) + ', current balance ' + pounds(net));

  const events = [
    ...history.map(row => ({ date: row.paidAt, income: Math.round(row.amount * 100), cost: 0 })),
    ...spending.items.map(row => ({ date: row.spentOn || row.createdAt, income: 0, cost: row.amountPence })),
  ].map(row => ({ ...row, time: new Date(row.date).getTime() })).sort((a, b) => a.time - b.time);
  if (!events.length || events.some(row => !row.date || !Number.isFinite(row.time))) return;

  let paid = 0;
  let used = 0;
  const points = events.map(row => {
    paid += row.income;
    used += row.cost;
    return { time: row.time, paid, left: paid - used };
  });
  if (paid !== gross || paid - used !== net) return;

  const first = points[0].time;
  const last = points[points.length - 1].time;
  const minimum = Math.min(0, ...points.map(point => point.left));
  const y = value => 102 - 94 * (value - minimum) / Math.max(1, gross - minimum);
  const x = time => 8 + 294 * (time - first) / Math.max(1, last - first);
  const line = key => 'M 4 ' + y(0) + points.map(point =>
    ' H ' + x(point.time) + ' V ' + y(point[key])).join('') + ' H 312';

  chart.innerHTML = `
    <svg viewBox="0 0 320 110" preserveAspectRatio="none" aria-hidden="true">
      <path d="M 4 ${y(0)} H 316" stroke="#ffffff38"/>
      <path d="${line('paid')}" fill="none" stroke="#94aaff" stroke-width="3" vector-effect="non-scaling-stroke"/>
      <path d="${line('left')}" fill="none" stroke="#84f1cc" stroke-width="2.5" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>
      <circle cx="312" cy="${y(gross)}" r="3" fill="#94aaff"/>
      <circle cx="312" cy="${y(net)}" r="3" fill="#84f1cc"/>
    </svg>
    <div class="fund-chart__axis muted"><span>${formatPaidAt(first)}</span><span>${formatPaidAt(last)}</span></div>`;
  chart.hidden = false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const graph = chart.querySelector('svg');
  const start = performance.now();
  function draw(now) {
    const progress = Math.min(1, Math.max(0, (now - start) / 1600));
    graph.style.clipPath = 'inset(0 ' + (100 * (1 - progress)) + '% 0 0)';
    const visible = points.filter(point => x(point.time) <= 320 * progress);
    const current = visible[visible.length - 1] || { paid: 0, left: 0 };
    collected.textContent = pounds(current.paid);
    balance.textContent = pounds(current.left);
    spent.textContent = pounds(current.paid - current.left) + ' spent on team activities';
    if (progress < 1) requestAnimationFrame(draw);
  }
  draw(start);
}

function renderStandings(container, sortedFunds, summary) {
  container.innerHTML = '';
  const topAmount = sortedFunds[0]?.amount || 1;

  sortedFunds.forEach((member, index) => {
    const card = document.createElement('article');
    card.className = 'leaderboard-row';
    card.style.setProperty('--stagger', String(index));
    const rank = getRankAtIndex(sortedFunds, index);
    const percentage = formatContributionPercentage((member.amount / (summary.total || 1)) * 100);
    const barWidth = Math.max(6, Math.round((member.amount / topAmount) * 100));

    card.innerHTML = `
      <a class="leaderboard-row-link" href="${escapeHtml(member.profilePath)}" aria-label="View ${escapeHtml(member.name)} in team directory">
        <span class="rank-badge${rank <= 3 ? ` rank-${rank}` : ''}">${rank}</span>
        <span class="member-initials" aria-hidden="true">${escapeHtml(member.initials)}</span>
        <div class="leaderboard-member-meta">
          <h2>${escapeHtml(member.name)}</h2>
          <p>${member.paymentCount} payment${member.paymentCount === 1 ? '' : 's'} • ${percentage}% of the fund</p>
          <span class="progress-wrap"><span class="progress-bar" style="--bar-width:${barWidth}%"></span></span>
        </div>
        <strong class="leaderboard-item-value">${formatFunds(member.amount)}</strong>
      </a>
    `;
    container.appendChild(card);
  });
}

function renderHistory({ list, filters, count }, history, sortedFunds) {
  let activeMember = '';

  const filterNames = ['', ...sortedFunds.map((member) => member.name)];
  filters.innerHTML = filterNames
    .map((name) => `
      <button type="button" class="history-filter" data-member="${escapeHtml(name)}" aria-pressed="${name === '' ? 'true' : 'false'}">
        ${name ? escapeHtml(name) : 'Everyone'}
      </button>
    `)
    .join('');

  const draw = () => {
    const visible = activeMember ? history.filter((payment) => payment.memberName === activeMember) : history;
    const visibleTotal = visible.reduce((sum, payment) => sum + payment.amount, 0);
    count.textContent = `${visible.length} payment${visible.length === 1 ? '' : 's'} • ${formatFunds(visibleTotal)}`;

    let currentMonth = '';
    let html = '';
    visible.forEach((payment, index) => {
      const month = formatMonth(payment.paidAt);
      if (month !== currentMonth) {
        currentMonth = month;
        html += `<li class="payment-history__month" aria-hidden="true">${escapeHtml(month)}</li>`;
      }
      html += `
        <li class="payment-history__item" style="--stagger:${Math.min(index, 12)}">
          <span class="member-initials" aria-hidden="true">${escapeHtml(payment.initials)}</span>
          <div class="payment-history__meta">
            <a href="${escapeHtml(payment.profilePath)}">${escapeHtml(payment.memberName)}</a>
            <span class="muted">${escapeHtml(formatPaidAt(payment.paidAt))}${payment.reference ? ` • “${escapeHtml(payment.reference)}”` : ''}</span>
          </div>
          <strong class="payment-history__amount">+${formatFunds(payment.amount)}</strong>
        </li>
      `;
    });
    list.innerHTML = html || '<li class="muted">No payments yet.</li>';
  };

  filters.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('.history-filter') : null;
    if (!button) return;
    activeMember = button.dataset.member || '';
    filters.querySelectorAll('.history-filter').forEach((item) => {
      item.setAttribute('aria-pressed', String(item === button));
    });
    draw();
  });

  draw();
}

bootProtectedPage(async ({ user }) => {
  const sortedFunds = getSortedTeamFunds();
  const summary = getTeamFundsSummary();
  const history = getPaymentHistory();

  document.getElementById('leaderboardContributorCount').textContent = String(summary.paidCount);
  document.getElementById('leaderboardPaymentCount').textContent = String(summary.totalPayments);
  document.getElementById('leaderboardSummaryTotal').textContent = formatFunds(summary.total);

  const latest = history[0];
  document.getElementById('fundHeroMeta').textContent = latest
    ? `${summary.totalPayments} payments from ${summary.paidCount} people • latest ${formatPaidAt(latest.paidAt)}`
    : 'No payments yet.';

  renderGrowthChart(user, history, summary.total);
  renderPayPanel(document.getElementById('payPanel'));
  renderStandings(document.getElementById('rows'), sortedFunds, summary);
  renderHistory(
    {
      list: document.getElementById('historyList'),
      filters: document.getElementById('historyFilters'),
      count: document.getElementById('historyCount'),
    },
    history,
    sortedFunds
  );

  initIcons();
});
