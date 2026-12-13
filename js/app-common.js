import { leaveAccount, requireAuth } from '/js/auth.js';
import { PREVIEW_MODE, UNDER_CONSTRUCTION_PATH } from '/js/config.js';
import { getMemberActiveSection, getVisibleMemberNavItems } from '/js/nav-config.js';

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character] || character;
  });
}

function formatRoleLabel(role = 'member') {
  return String(role || 'member')
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((chunk) => chunk.charAt(0).toUpperCase() + chunk.slice(1))
    .join(' ');
}

function getDisplayName(ctx) {
  const explicitName = ctx.membership?.displayName || ctx.user?.displayName;
  if (explicitName?.trim()) return explicitName.trim();

  const email = ctx.user?.email || '';
  if (email.includes('@')) return email.split('@')[0];

  return 'Team Member';
}

function getSessionInitials(name, fallback = 'TS') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return fallback;
}

function buildNavLink(item, activeSection) {
  const current = item.section === activeSection ? ' aria-current="page"' : '';
  const previewRoute = item.previewRoute ? ' data-preview-route' : '';
  const kind = item.kind || 'primary';
  return `
    <a href="${item.href}" class="nav-link nav-link--${kind}" data-app-section="${item.section}" data-nav-kind="${kind}"${current}${previewRoute}>
      <i data-lucide="${item.icon}" class="icon"></i>${item.label}
    </a>
  `;
}

function isAdminUser(ctx) {
  return String(ctx?.membership?.role || '').toLowerCase() === 'admin';
}

function buildLogoutLink() {
  return `
    <a href="#" id="logoutLink" class="nav-link nav-link--secondary nav-link--logout" data-nav-kind="secondary">
      <i data-lucide="log-out" class="icon"></i>Logout
    </a>
  `;
}

function wireLogoutLink() {
  const logoutLink = document.getElementById('logoutLink');
  if (!logoutLink || logoutLink.dataset.bound === 'true') return;

  logoutLink.dataset.bound = 'true';
  logoutLink.addEventListener('click', async (event) => {
    event.preventDefault();

    await leaveAccount(logoutLink);
  });
}

function renderMemberMenu(row, activeSection, ctx) {
  if (!row) return;
  row.querySelector('.site-nav')?.remove();
  const items = getVisibleMemberNavItems({ isAdmin: isAdminUser(ctx) });
  const shortcuts = document.createElement('nav');
  shortcuts.className = 'member-shortcuts';
  shortcuts.setAttribute('aria-label', 'Sections');
  shortcuts.innerHTML = items.filter(item => item.kind === 'primary').map(item =>
    buildNavLink(item, activeSection)).join('');
  const menu = document.createElement('nav');
  menu.id = 'member-menu';
  menu.setAttribute('popover', 'auto');
  menu.setAttribute('aria-label', 'Member menu');
  const name = getDisplayName(ctx);
  menu.innerHTML = `
    <div class="menu-account"><strong>${escapeHtml(name)}</strong>
      <small>${escapeHtml(ctx.user.email || '')} · ${escapeHtml(formatRoleLabel(ctx.membership.role))}</small>
    </div>
    ${items.map(item => buildNavLink(item, activeSection)).join('')}
    <button type="button" data-switch-account>Switch account</button>
    ${buildLogoutLink()}`;
  document.body.append(menu);
  const toggle = document.createElement('button');
  toggle.className = 'member-toggle';
  toggle.type = 'button';
  toggle.setAttribute('popovertarget', menu.id);
  toggle.innerHTML = `<span aria-hidden="true">${escapeHtml(getSessionInitials(name))}</span> Menu`;
  if (!('showPopover' in menu)) {
    menu.removeAttribute('popover');
    menu.hidden = true;
    toggle.onclick = () => { menu.hidden = !menu.hidden; };
    document.addEventListener('click', event => {
      if (!toggle.contains(event.target) && !menu.contains(event.target)) menu.hidden = true;
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') menu.hidden = true;
    });
  }
  row.append(shortcuts, toggle);
  wireLogoutLink();
}

function renderTabBar(activeSection, ctx) {
  let tabBar = document.querySelector('.app-tabbar');
  if (!tabBar) {
    tabBar = document.createElement('nav');
    tabBar.className = 'app-tabbar';
    tabBar.setAttribute('aria-label', 'Primary app navigation');
    document.body.appendChild(tabBar);
  }

  const items = getVisibleMemberNavItems({ isAdmin: isAdminUser(ctx), includeSecondary: false });
  tabBar.innerHTML = items.map((item) => {
    const current = item.section === activeSection ? ' aria-current="page"' : '';
    return `
      <a href="${item.href}" class="app-tabbar-link" data-app-section="${item.section}"${current}>
        <i data-lucide="${item.icon}" class="icon"></i>
        <span>${({ dashboard: 'Home', leaderboard: 'Ranks' })[item.section] || item.label}</span>
      </a>
    `;
  }).join('');
}

function decorateProtectedTitle(brand) {
  if (!brand || brand.dataset.branded === 'true') return;

  const titleText = brand.textContent?.trim() || 'Team Social Fund';
  brand.dataset.branded = 'true';
  brand.innerHTML = `
    <span class="app-brand-badge" aria-hidden="true">
      <img src="/app/images/icon-image-cake-on-scale.png" alt="" loading="eager" decoding="async" />
    </span>
    <span class="app-page-title-text">${escapeHtml(titleText)}</span>
  `;
}

function enhanceProtectedChrome(ctx) {
  const activeSection = getMemberActiveSection(window.location.pathname) || 'dashboard';
  const header = document.querySelector('.site-header');
  const headerRow = header?.querySelector('.header-row') || header?.querySelector('.site-shell');
  const main = document.querySelector('main');
  const brand = headerRow?.querySelector('.brand, .section-header');


  document.body.classList.add('protected-app');
  document.body.dataset.appSection = activeSection;
  header?.classList.add('app-site-header');
  main?.classList.add('app-main-shell');

  headerRow?.classList.add('app-header-row', 'member-header');
  brand?.classList.add('app-page-title');
  decorateProtectedTitle(brand);
  renderMemberMenu(headerRow, activeSection, ctx);
  renderTabBar(activeSection, ctx);
}

export function initIcons() {
  if (window.lucide?.createIcons) {
    window.lucide.createIcons();
  }
}

export function initMobileNav() {
  const mobileQuery = window.matchMedia('(max-width: 768px)');
  const isProtectedApp = document.body.classList.contains('protected-app');
  const isPublicApp = !isProtectedApp;

  const updateHeaderScrollState = () => {
    document.querySelectorAll('.site-header').forEach((header) => {
      const shouldCompact = mobileQuery.matches && window.scrollY > 40;
      header.dataset.compact = shouldCompact ? 'true' : 'false';
    });
  };

  const navContainers = document.querySelectorAll('.header-row, .site-header > .site-shell');

  navContainers.forEach((headerRow, index) => {
    const nav = headerRow.querySelector('.site-nav');
    if (!nav || headerRow.querySelector('.nav-toggle')) return;

    if (isProtectedApp) {
      headerRow.classList.add('has-mobile-nav');
      return;
    }

    if (isPublicApp) {
      headerRow.classList.add('mobile-bottom-nav');
      nav.dataset.open = 'true';
      return;
    }

    const toggle = document.createElement('button');
    const navId = nav.id || `site-nav-${index + 1}`;
    nav.id = navId;

    toggle.className = 'nav-toggle';
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', navId);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Toggle navigation menu');
    toggle.innerHTML = `
      <span class="nav-toggle-line"></span>
      <span class="nav-toggle-line"></span>
      <span class="nav-toggle-line"></span>
    `;

    toggle.addEventListener('click', () => {
      const open = nav.dataset.open === 'true';
      nav.dataset.open = open ? 'false' : 'true';
      toggle.setAttribute('aria-expanded', String(!open));
    });

    nav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        nav.dataset.open = 'false';
        toggle.setAttribute('aria-expanded', 'false');
      });
    });

    headerRow.classList.add('has-mobile-nav');
    headerRow.insertBefore(toggle, nav);
  });

  updateHeaderScrollState();
  window.addEventListener('scroll', updateHeaderScrollState, { passive: true });
  mobileQuery.addEventListener('change', updateHeaderScrollState);
}

export function showPreviewModeIndicator() {
  if (!PREVIEW_MODE || document.getElementById('previewModeBadge')) return;

  const badge = document.createElement('div');
  badge.id = 'previewModeBadge';
  badge.className = 'preview-mode-badge';
  badge.textContent = 'Preview Mode';
  document.body.appendChild(badge);
}

export function initPreviewNavigation() {
  if (!PREVIEW_MODE) return;

  document.querySelectorAll('[data-preview-route]').forEach((link) => {
    link.setAttribute('href', UNDER_CONSTRUCTION_PATH);
  });
}

export function initPreviewGates(root = document) {
  if (!PREVIEW_MODE) return;

  root.querySelectorAll('[data-preview-gate]').forEach((element) => {
    element.classList.add('preview-gate');
    element.addEventListener('click', (event) => {
      event.preventDefault();
      window.location.href = UNDER_CONSTRUCTION_PATH;
    });
  });
}

export function bootProtectedPage(onReady) {
  requireAuth({
    onReady: async (ctx) => {
      enhanceProtectedChrome(ctx);
      document.querySelectorAll('[data-switch-account]').forEach(button => {
        button.disabled = false;
        button.onclick = () => leaveAccount(button, true);
      });
      initPreviewNavigation();
      showPreviewModeIndicator();
      initMobileNav();
      initIcons();
      await onReady(ctx);
      initIcons();
    },
  });
}
