import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { findSiteArticle } from '../src/sites.mjs';
import { citationURL, citationKey, readCitationMetadata, buildBibTeX, buildExcerpt } from '../src/citation.mjs';

const short = 'https://mp.weixin.qq.com/s/Jfsnkl-uEcX08bkTEXjJRA';
const long = 'https://mp.weixin.qq.com/s?__biz=MzA%3D&mid=123&idx=1';
const doc = (header = '', body = '<h2>小标题</h2><p>控制样本正文。</p>', head = '') =>
  parseHTML(`<html><head>${head}</head><body><main><div id="img-content"><h1 id="activity-name">控制样本标题</h1><div id="meta_content">${header}</div><div id="js_content">${body}</div></div></main></body></html>`).document;

test('WeChat short and long links use article DOM only, not verification or unrelated pages', () => {
  for (const url of [short, long]) assert.equal(findSiteArticle(doc(), url).rootEl.id, 'img-content');
  for (const url of ['https://example.org/s/example', 'https://mp.weixin.qq.com/s?mid=123', 'https://mp.weixin.qq.com/safe']) {
    assert.equal(findSiteArticle(doc(), url), null);
  }
  assert.equal(findSiteArticle(doc('', ''), short), null);
  assert.equal(findSiteArticle(parseHTML('<html><body><div id="tips"><button id="js_verify">去验证</button></div></body></html>').document, short), null);
});

test('WeChat citations prefer a byline, then account name, and never use quoted metadata', () => {
  const page = doc('<a id="js_name">测试号</a><span id="js_author_name">张三</span><em id="publish_time">2026年11月9日 10:40</em>',
    '<p>控制样本</p><span itemprop="dateModified">2001-01-01</span>');
  const article = findSiteArticle(page, short);
  const data = readCitationMetadata(page, article, short);
  assert.equal(data.author, '张三');
  assert.equal(data.published, '2026-11-09');
  assert.equal(data.modified, '');
  assert.match(buildBibTeX(data), /@online\{wechat[0-9a-f]+,/);
  assert.ok(buildExcerpt(data, '选中的文字').includes(short));
  page.querySelector('#js_author_name').remove();
  assert.equal(readCitationMetadata(page, findSiteArticle(page, short), short).author, '测试号');
});

test('WeChat long links retain article identity and optional signature, not share or session fields', () => {
  const signed = long + '&sn=ABCDEF0123456789abcdef0123456789';
  assert.equal(citationURL(signed + '&scene=1&sessionid=private#rd'), signed);
  assert.equal(citationURL(short + '?scene=1#rd'), short);
  assert.equal(citationKey(signed), citationKey(long + '&scene=2'));
  assert.notEqual(citationKey(long), citationKey(long.replace('idx=1', 'idx=2')));
});

test('a canonical URL for another WeChat article cannot supply fallback author or date', () => {
  const page = doc('', undefined, `<link rel="canonical" href="${long.replace('idx=1', 'idx=2')}"><meta property="og:title" content="控制样本标题"><meta name="author" content="旧作者"><meta property="article:published_time" content="2020-01-01">`);
  const data = readCitationMetadata(page, findSiteArticle(page, long), long);
  assert.equal(data.author, '');
  assert.equal(data.published, '');
});
