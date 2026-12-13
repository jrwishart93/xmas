import { escapeHtml as esc, formatDate } from '/js/api.js';
import { STAGE_LABELS } from '/js/constants.js';

const activity = item => Math.max(item.createdAt || 0, item.lastCommentAt || 0, item.courtRequestedAt || 0, item.resolvedAt || 0, item.paidAt || 0);
const countLabel = n => n ? n + (n === 1 ? ' comment' : ' comments') : 'Add a comment';
const stamp = ms => ms ? new Date(ms).toLocaleString('en-GB', { day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' }) : '';

export function discussion(item) {
  return `<details class="court-thread" data-thread="${esc(item.id)}">
    <summary>${countLabel(item.commentCount)}</summary>
    <div class="thread-list"></div>
    <form>
      <textarea required maxlength="500" rows="2" aria-label="Comment on ${esc(item.clauseTitle)}" placeholder="Add context or describe what you saw…"></textarea>
      <div class="thread-controls">
        <label><input type="checkbox" name="witness"> I witnessed this</label>
        <button type="submit" class="btn">Post comment</button>
      </div>
      <small>Visible to the team. Comments don’t count as votes.</small>
    </form>
    <p role="status"></p>
  </details>`;
}

export function bindDiscussions(root, api, getCases) {
  async function load(thread) {
    const status = thread.querySelector('[role=status]');
    const id = thread.dataset.thread;
    status.textContent = 'Loading comments…';
    try {
      const { comments } = await api('/api/case-comments?case=' + encodeURIComponent(id));
      const item = getCases().find(row => row.id === id);
      if (item) {
        item.commentCount = comments.length;
        item.lastCommentAt = comments.at(-1)?.createdAt;
      }
      const html = comments.map(row => `<article class="thread-note">
        <strong>${esc(row.author)}</strong> ${row.witness ? '<span class="witness">Witness</span>' : ''}
        <small>${stamp(row.createdAt)}</small>
        <p>${esc(row.text)}</p>
        ${row.canRemove ? `<button type="button" data-remove-comment="${esc(row.id)}">Remove</button>` : ''}
      </article>`).join('');
      for (const other of root.querySelectorAll('[data-thread]')) {
        if (other.dataset.thread !== id) continue;
        other.querySelector('summary').textContent = countLabel(comments.length);
        other.querySelector('.thread-list').innerHTML = html;
      }
      status.textContent = '';
    } catch {
      status.textContent = 'Could not load comments. Close and reopen the discussion to retry.';
    }
  }

  async function change(thread, removeId) {
    if (thread.dataset.busy) return;
    const form = thread.querySelector('form');
    const field = form.querySelector('textarea');
    const status = thread.querySelector('[role=status]');
    const text = field.value.trim();
    if (!removeId && !text) {
      status.textContent = 'Write a comment first.';
      return;
    }
    if (removeId && !window.confirm('Remove this comment?')) return;
    thread.dataset.busy = 'true';
    form.querySelectorAll('button,input,textarea').forEach(el => el.disabled = true);
    status.textContent = 'Saving…';
    try {
      await api('/api/case-comments?case=' + encodeURIComponent(thread.dataset.thread), {
        method: removeId ? 'DELETE' : 'POST',
        body: removeId ? { id: removeId } : { text, witness: form.elements.witness.checked },
      });
      if (!removeId) form.reset();
      await load(thread);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      delete thread.dataset.busy;
      form.querySelectorAll('button,input,textarea').forEach(el => el.disabled = false);
    }
  }
  root.addEventListener('toggle', event => {
    if (event.target.matches('[data-thread]') && event.target.open) load(event.target);
  }, true);
  root.addEventListener('submit', event => {
    const thread = event.target.closest('[data-thread]');
    if (!thread) return;
    event.preventDefault();
    change(thread);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-remove-comment]');
    if (button) change(button.closest('[data-thread]'), button.dataset.removeComment);
  });
}

function post(item) {
  const person = esc(item.accusedName);
  const reporter = esc(item.reporterName);
  const headline = {
    awaiting_plea: reporter + ' reported ' + person,
    pleaded_guilty: person + (item.isConfession ? ' owned up' : ' pleaded guilty'),
    court_requested: person + ' contested the accusation',
    court_convicted: 'Kangaroo Court found ' + person + ' guilty',
    court_acquitted: 'Kangaroo Court cleared ' + person,
    dismissed: 'Case against ' + person + ' dismissed',
    court_costs: person + ' was charged court costs',
  }[item.stage] || 'Case involving ' + person;
  const initials = item.accusedName.split(/\s+/).map(word => word[0]).join('').slice(0,2).toUpperCase();
  const open = ['awaiting_plea','court_requested'].includes(item.stage);
  const action = item.canPlead ? 'Enter plea' : item.canVote && !item.vote?.myVote ? 'Vote in court' : 'View case';
  return `<article class="court-post">
    <header><span aria-hidden="true" class="court-avatar">${esc(initials)}</span>
      <div><h3>${headline}</h3><small>Updated ${stamp(activity(item))}</small></div>
    </header>
    <div class="court-story">
      <span class="court-state ${open ? 'pending' : ''}">${esc(STAGE_LABELS[item.stage] || item.stage)}</span>
      <strong>${esc(item.clauseId)} · ${esc(item.clauseTitle)}</strong>
      ${item.brief ? `<p>${esc(item.brief)}</p>` : ''}
      <small>${item.isConfession ? 'Self-reported' : 'Reported by ' + reporter} · ${formatDate(item.createdAt)}</small>
    </div>
    <a class="court-link" href="/app/issue/?case=${encodeURIComponent(item.id)}#caseList">${action} →</a>
    ${discussion(item)}
  </article>`;
}

export function initFeed(api) {
  const root = document.getElementById('courtFeed');
  const list = root.querySelector('.court-stream');
  const more = root.querySelector('[data-more]');
  const status = root.querySelector('[role=status]');
  const refresh = root.querySelector('[data-refresh]');
  let rows = [];
  let limit = 3;
  const drafts = new Map();
  bindDiscussions(root, api, () => rows);
  function draw() {
    const filter = root.querySelector('select').value;
    const filtered = rows.filter(row => filter === 'all' ||
      (filter === 'court' && row.stage.startsWith('court_')) ||
      (filter === 'mine' && (row.isReporter || row.isAccused)) || row.stage === filter);
    for (const thread of list.querySelectorAll('[data-thread]')) {
      const field = thread.querySelector('textarea');
      if (field.value) drafts.set(thread.dataset.thread, [field.value, thread.querySelector('input').checked]);
      else drafts.delete(thread.dataset.thread);
    }
    list.innerHTML = filtered.slice(0, limit).map(post).join('');
    for (const thread of list.querySelectorAll('[data-thread]')) {
      const draft = drafts.get(thread.dataset.thread);
      if (!draft) continue;
      thread.querySelector('textarea').value = draft[0];
      thread.querySelector('input').checked = draft[1];
      thread.open = true;
    }
    status.textContent = filtered.length ? '' : 'No cases to show here yet.';
    more.hidden = filtered.length <= limit;
  }
  more.onclick = () => {
    const shown = list.children.length;
    limit += 5;
    const previous = [...list.children];
    draw();
    for (let i = 0; i < shown; i++) list.children[i].replaceWith(previous[i]);
  };
  root.querySelector('select').onchange = () => { limit = 3; draw(); };
  refresh.onclick = async () => {
    refresh.disabled = true;
    status.textContent = 'Loading activity…';
    try {
      const result = await api('/api/cases');
      rows = result.cases.sort((a,b) => activity(b) - activity(a));
      draw();
    } catch {
      status.textContent = 'Could not load activity. Try Refresh.';
    } finally {
      refresh.disabled = false;
    }
  };
  refresh.click();
}
