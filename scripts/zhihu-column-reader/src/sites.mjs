// Platform DOM contracts are kept separate from reading state and rendering.
import { wechatArticleRoute } from './citation.mjs';

export function articlePath(pathname) {
  let match = pathname.match(/^\/p\/([^/]+)\/?$/);
  if (match) return { site: 'zhihu', id: match[1] };
  match = pathname.match(/^\/([A-Za-z0-9_]{1,15})\/article\/(\d+)\/?$/);
  return match ? { site: 'x', handle: match[1].toLowerCase(), id: match[2] } : null;
}

export function articleBlocks(rich) {
  const nodes = [...rich.querySelectorAll('h1,h2,h3,h4,p,li,pre,blockquote,figure,table,[data-block="true"],.longform-unstyled,.longform-unstyled-narrow')];
  return nodes.filter((node, i) => !nodes.slice(0, i).some(parent => parent.contains(node) && parent.textContent.trim() === node.textContent.trim()));
}

export function articleHeadings(rich) {
  return [...rich.querySelectorAll('h1,h2,h3,h4,[role="heading"][aria-level],.longform-header-one,.longform-header-one-narrow,.longform-header-two,.longform-header-two-narrow')]
    .filter((node, i, nodes) => node.textContent.trim() && !nodes.slice(0, i).some(parent => parent.contains(node)));
}

export function headingLevel(node) {
  const semantic = /^H[1-6]$/.test(node.tagName) ? Number(node.tagName[1]) : Number(node.getAttribute('aria-level'));
  if (semantic >= 1 && semantic <= 6) return semantic;
  return /longform-header-one/.test(node.className) ? 1 : 2;
}

// X can render the entire article in divs, without an article or main landmark.
function findXWrapper(richEl, available) {
  const doc = richEl.ownerDocument;
  for (let rootEl = richEl.parentElement; rootEl && rootEl !== doc.body && rootEl !== doc.documentElement; rootEl = rootEl.parentElement) {
    const titles = [...rootEl.querySelectorAll('h1, [data-article-part="title"]')].filter(el =>
      !el.closest('.x-article-body, nav, aside, [role="navigation"], [role="dialog"], [role="tooltip"]') &&
      available(el) && el.textContent.trim());
    if (!titles.length) continue;
    if (titles.length !== 1 || [...rootEl.querySelectorAll('.x-article-body')].filter(available).length !== 1) return null;
    return { rootEl, richEl, titleEl: titles[0] };
  }
  return null;
}

export function findSiteArticle(doc, currentURL) {
  const url = new URL(currentURL);
  if (url.hostname === 'mp.weixin.qq.com') {
    if (!wechatArticleRoute(url)) return null;
    const richEl = doc.querySelector('#js_content');
    const titleEl = doc.querySelector('#activity-name');
    if (!richEl || !titleEl || !titleEl.textContent.trim() || richEl.contains(titleEl) ||
      [richEl, titleEl].some(el => el.closest('[hidden],[aria-hidden="true"],[contenteditable="true"]')) ||
      (!richEl.textContent.trim() && !richEl.querySelector('img,video,pre,svg'))) return null;
    let rootEl = richEl.parentElement;
    while (rootEl && rootEl !== doc.body && !rootEl.contains(titleEl)) rootEl = rootEl.parentElement;
    if (!rootEl || rootEl === doc.body || rootEl === doc.documentElement) return null;
    const outsideBody = el => el && !richEl.contains(el);
    const authorEl = ['#js_author_name', '#js_name', '#js_profile_qrcode .profile_nickname']
      .map(selector => rootEl.querySelector(selector)).find(el => outsideBody(el) && el.textContent.trim());
    const timeEl = rootEl.querySelector('#publish_time');
    return { site: 'wechat', rootEl, titleEl, richEl, authorEl, timeEl: outsideBody(timeEl) ? timeEl : null };
  }
  const route = articlePath(url.pathname);
  if (!route) return null;
  if (route.site === 'zhihu') {
    const rootEl = doc.querySelector('article.Post-Main');
    const titleEl = rootEl?.querySelector('h1.Post-Title');
    const richEl = rootEl?.querySelector('.Post-RichTextContainer .RichText, .RichText.Post-RichText') || rootEl?.querySelector('.RichText');
    if (!rootEl || !titleEl || !richEl || richEl.closest('.Post-Editor, .RichText--editable')) return null;
    return { site: 'zhihu', rootEl, titleEl, richEl,
      headerEl: rootEl.querySelector('.Post-Header'), authorEl: rootEl.querySelector('.Post-Author'),
      timeEl: rootEl.querySelector('.ContentItem-time'), timeZone: 'Asia/Shanghai' };
  }
  const available = node => !node.closest('[hidden],[aria-hidden="true"]') && node.getAttribute('contenteditable') !== 'true';
  const readViews = [...doc.querySelectorAll('[data-testid="twitterArticleReadView"]')].filter(node => available(node) && !node.parentElement?.closest('[data-testid="twitterArticleReadView"]'));
  const candidates = [];
  for (const rootEl of readViews) {
    const richEl = rootEl.querySelector('[data-testid="twitterArticleRichTextView"], [data-testid="longformRichTextComponent"]');
    const titleEl = rootEl.querySelector('[data-testid="twitter-article-title"]') || [...rootEl.querySelectorAll('h1')].find(el => !richEl?.contains(el));
    if (richEl && titleEl && !richEl.contains(titleEl) && available(richEl)) candidates.push({ rootEl, richEl, titleEl });
  }
  if (!candidates.length) {
    for (const richEl of doc.querySelectorAll('.x-article-body')) {
      if (!available(richEl) || richEl.closest('[contenteditable="true"], [role="dialog"], [role="tooltip"]')) continue;
      const rootEl = richEl.closest('article') || richEl.closest('main');
      if (rootEl) {
        const titleEl = [...rootEl.querySelectorAll('h1')].find(el => !richEl.contains(el) && available(el));
        if (titleEl) candidates.push({ rootEl, richEl, titleEl });
      } else {
        const article = findXWrapper(richEl, available);
        if (article) candidates.push(article);
      }
    }
  }
  const scopeFor = item => item.rootEl.closest('article[data-testid="tweet"]') || item.rootEl.parentElement?.closest('article[data-testid="tweet"]') || item.rootEl;
  const linkedIds = item => [...scopeFor(item).querySelectorAll('a[href]')].filter(link => !item.richEl.contains(link)).map(link => {
    try {
      const target = new URL(link.getAttribute('href'), currentURL);
      if (!/^(?:www\.)?(?:x|twitter)\.com$/.test(target.hostname)) return null;
      return target.pathname.match(/^\/[^/]+\/(?:status|article)\/(\d+)(?:\/analytics|\/media\/\d+)?\/?$/)?.[1];
    } catch (_) { return null; }
  }).filter(Boolean);
  const bound = candidates.filter(item => linkedIds(item).includes(route.id));
  const eligible = bound.length ? bound : candidates.filter(item => linkedIds(item).length === 0);
  if (eligible.length !== 1) return null;
  const article = eligible[0];
  const scope = scopeFor(article);
  const outsideBody = node => !article.richEl.contains(node) && !node.closest('[role="dialog"],[role="tooltip"]');
  const profiles = [...scope.querySelectorAll('a[href]')].filter(link => {
    if (!outsideBody(link) || !link.textContent.trim()) return false;
    try {
      const url = new URL(link.getAttribute('href'), currentURL);
      return /^(?:www\.)?(?:x|twitter)\.com$/.test(url.hostname) && url.pathname.toLowerCase().replace(/\/$/, '') === '/' + route.handle;
    } catch (_) { return false; }
  });
  const authorEl = profiles.find(link => !link.textContent.trim().startsWith('@')) || profiles[0] || null;
  const authorName = authorEl?.textContent.replace(new RegExp(`\\s*@${route.handle}$`, 'i'), '').trim() || '';
  const times = [...scope.querySelectorAll('time[datetime]')].filter(outsideBody);
  const timeEl = times.find(time => {
    const href = time.closest('a[href]')?.getAttribute('href');
    try { return href && new RegExp(`^/[^/]+/(?:status|article)/${route.id}/?$`).test(new URL(href, currentURL).pathname); } catch (_) { return false; }
  }) || (times.length === 1 && scope === article.rootEl ? times[0] : null);
  return { ...article, site: 'x', authorEl, authorName, timeEl, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    coverEl: [...article.rootEl.querySelectorAll('[data-testid="tweetPhoto"] img, [data-article-part="cover"] img')]
      .find(img => !article.richEl.contains(img)) || null };
}
