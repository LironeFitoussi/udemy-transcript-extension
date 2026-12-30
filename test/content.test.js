/**
 * Tests for content.js. Run with: node --test
 * The script is loaded into a sandbox with a fake Udemy page and API.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

const COURSE = '[data-purpose="course-header-title"]';
const SIDEBAR = 'li[aria-current="true"] [data-purpose="item-title"]';
const VTT = 'WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nHello\n\nNOTE skip me\n\n2\n00:00:02.000 --> 00:00:04.000\nworld\n';

/** Load content.js with the given page elements and API captions. */
function load({ elements = {}, captions = [], title = 'API Lesson', index = 12 } = {}) {
  const context = {
    console: { log() {}, warn() {}, error() {} },
    window: { location: { hostname: 'localhost', pathname: '/course/x/learn/lecture/42' } },
    document: {
      querySelector(selector) {
        if (selector === '[data-module-id="course-taking"]') {
          return { getAttribute: () => '{"courseId":7}' };
        }
        return selector in elements ? { innerText: elements[selector] } : null;
      },
    },
    fetch: async (url) => ({
      ok: true,
      json: async () => ({ title, object_index: index, asset: { captions } }),
      text: async () => VTT,
    }),
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context;
}

test('parseVtt keeps only the spoken text', () => {
  assert.strictEqual(load().parseVtt(VTT.replace(/\n/g, '\r\n')), 'Hello world');
});

test('API returns the transcript and the lesson title', async () => {
  const page = load({ captions: [{ locale_id: 'en_US', url: 'https://cdn/x.vtt' }] });
  const { text, lessonTitle } = await page.fetchTranscriptFromApi();
  assert.strictEqual(text, 'Hello world');
  assert.strictEqual(lessonTitle, '12. API Lesson');
});

test('lesson with no captions returns no text but keeps the title', async () => {
  const { text, lessonTitle } = await load().fetchTranscriptFromApi();
  assert.strictEqual(text, null);
  assert.strictEqual(lessonTitle, '12. API Lesson');
});

test('all three formats use the real lesson and course titles', () => {
  const page = load({ elements: { h1: 'My Course', [COURSE]: 'My Course' } });
  const format = (name) =>
    page.formatTranscript('Hi', { format: name, includeMetadata: true }, 'My Lesson');

  assert.match(format('plain'), /^COURSE: My Course\nLESSON: My Lesson\nDATE: .+\n---\n\nHi$/);
  assert.match(format('markdown'), /^## My Lesson\n_My Course — .+_\n\nHi$/);
  const json = JSON.parse(format('json'));
  assert.deepStrictEqual(
    [json.transcript, json.lessonTitle, json.courseTitle],
    ['Hi', 'My Lesson', 'My Course'],
  );
});

test('a lesson without an index keeps the bare title', async () => {
  const { lessonTitle } = await load({ index: null }).fetchTranscriptFromApi();
  assert.strictEqual(lessonTitle, 'API Lesson');
});

test('without an API title the numbered sidebar title is used', () => {
  const page = load({ elements: { [SIDEBAR]: '12. Sidebar Lesson' } });
  assert.strictEqual(page.getMetadata(null).lessonTitle, '12. Sidebar Lesson');
});
