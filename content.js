/**
 * UDEMY TRANSCRIPT COPIER - Content Script
 * Injected into Udemy lesson pages
 */

// Configuration
const CONFIG = {
  TRANSCRIPT_SELECTOR: '[data-purpose="transcript-panel"]',
  CONTROL_BAR_SELECTOR: '[data-purpose="video-controls"]',
  FULLSCREEN_BTN_SELECTOR: 'button[data-purpose="theatre-mode-toggle-button"]',
  COURSE_TITLE_SELECTOR: '[data-purpose="course-header-title"]',
  CURRENT_LESSON_SELECTOR: 'li[aria-current="true"] [data-purpose="item-title"]',
  EXTENSION_ID: 'udemy-transcript-copier'
};

// Default user preferences
const DEFAULT_PREFS = {
  format: 'plain',        // 'plain' | 'markdown' | 'json'
  includeMetadata: false, // prepend course/lesson title + date
};

/**
 * Load user preferences from chrome.storage.sync
 * @returns {Promise<object>} User preferences
 */
function loadPrefs() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(DEFAULT_PREFS, (prefs) => {
      resolve(prefs);
    });
  });
}

/**
 * Extract course ID from the page's data-module-args attribute.
 * @returns {string|null}
 */
function getCourseId() {
  const el = document.querySelector('[data-module-id="course-taking"]');
  if (!el) return null;
  try {
    const args = JSON.parse(el.getAttribute('data-module-args') || '{}');
    return args.courseId ? String(args.courseId) : null;
  } catch {
    return null;
  }
}

/**
 * Extract lecture ID — URL is always up-to-date on SPA navigation,
 * so check it first. Fall back to data-module-args for edge cases
 * where the lecture is loaded without a URL change.
 * @returns {string|null}
 */
function getLectureId() {
  // URL is updated synchronously by the SPA router — always current
  const fromUrl = getLectureIdFromUrl();
  if (fromUrl) return fromUrl;

  // Fallback: data-module-args (may lag slightly after navigation)
  try {
    const el = document.querySelector('[data-module-id="course-taking"]');
    const args = JSON.parse(el?.getAttribute('data-module-args') || '{}');
    if (args.initialCurriculumItemId) return String(args.initialCurriculumItemId);
  } catch {}
  return null;
}

/**
 * Parse a WebVTT string into clean plain text (no timestamps, no cue IDs).
 * @param {string} vtt
 * @returns {string}
 */
function parseVtt(vtt) {
  return vtt
    .split('\n')
    .filter(line => {
      const t = line.trim();
      return t &&
        t !== 'WEBVTT' &&
        !t.includes('-->') &&       // timestamp lines
        !/^\d+$/.test(t) &&         // bare cue index numbers
        !t.startsWith('NOTE') &&
        !t.startsWith('STYLE') &&
        !t.startsWith('REGION');
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fetch transcript via Udemy's API — no sidebar interaction needed.
 * Uses the browser's existing session cookies for auth.
 * Also returns the lesson title, which the API knows even when the page does not show it.
 * @returns {Promise<{ text: string|null, lessonTitle: string|null }>}
 */
async function fetchTranscriptFromApi() {
  let lessonTitle = null;
  const result = (text = null) => ({ text, lessonTitle });

  const courseId = getCourseId();
  const lectureId = getLectureId();

  if (!courseId || !lectureId) {
    console.warn('[UTC] Could not determine courseId or lectureId', { courseId, lectureId });
    return result();
  }

  // Step 1: get the captions array for this lecture
  const apiUrl = `https://www.udemy.com/api-2.0/users/me/subscribed-courses/${courseId}/lectures/${lectureId}/?fields[lecture]=title,object_index,asset&fields[asset]=captions&page_size=100`;

  let captionsArr;
  try {
    const res = await fetch(apiUrl, { credentials: 'include' });
    if (!res.ok) {
      console.warn('[UTC] Lecture API returned', res.status);
      return result();
    }
    const data = await res.json();
    captionsArr = data?.asset?.captions;
    if (data?.title) {
      // Number it like the curriculum sidebar does: "12. Title"
      lessonTitle = data.object_index ? `${data.object_index}. ${data.title}` : data.title;
    }
  } catch (err) {
    console.warn('[UTC] Lecture API fetch failed', err);
    return result();
  }

  if (!Array.isArray(captionsArr) || captionsArr.length === 0) {
    console.warn('[UTC] No captions available for this lecture');
    return result();
  }

  // Step 2: prefer English by locale_id or video_label, fall back to first available
  const isEnglish = c =>
    c.locale_id === 'en_US' ||
    c.locale_id?.startsWith('en') ||
    c.video_label?.toLowerCase().includes('english');

  const caption = captionsArr.find(isEnglish) || captionsArr[0];

  if (!caption?.url) return result();

  // Step 3: fetch the VTT file and parse it
  try {
    const vttRes = await fetch(caption.url);
    if (!vttRes.ok) {
      console.warn('[UTC] VTT fetch returned', vttRes.status);
      return result();
    }
    const vttText = await vttRes.text();
    return result(parseVtt(vttText) || null);
  } catch (err) {
    console.warn('[UTC] VTT fetch failed', err);
    return result();
  }
}

/**
 * Find where the lecture sits inside its section, from the course curriculum.
 * Only lectures are counted (not quizzes or assignments).
 * @returns {Promise<string|null>} e.g. "Section 16, lesson 5"
 */
async function fetchSectionPosition() {
  const courseId = getCourseId();
  const lectureId = getLectureId();
  if (!courseId || !lectureId) return null;

  let url = `https://www.udemy.com/api-2.0/courses/${courseId}/subscriber-curriculum-items/?page_size=1000&fields[chapter]=object_index&fields[lecture]=object_index`;
  let section = null;
  let position = 0;

  try {
    while (url) {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        console.warn('[UTC] Curriculum API returned', res.status);
        return null;
      }
      const data = await res.json();
      for (const item of data.results || []) {
        if (item._class === 'chapter') {
          section = item.object_index;
          position = 0;
        } else if (item._class === 'lecture') {
          position++;
          if (String(item.id) === lectureId) {
            return section ? `Section ${section}, lesson ${position}` : null;
          }
        }
      }
      url = data.next;
    }
  } catch (err) {
    console.warn('[UTC] Curriculum API fetch failed', err);
  }
  return null;
}

/**
 * Fallback: read transcript from the sidebar DOM if already open.
 * @returns {string|null}
 */
function getTranscriptFromDom() {
  const panel = document.querySelector('[data-purpose="transcript-panel"]');
  if (!panel) return null;
  const cues = Array.from(panel.querySelectorAll('[data-purpose="cue-text"]'));
  if (cues.length > 0) {
    return cues.map(c => c.innerText.trim()).filter(Boolean).join(' ');
  }
  const raw = panel.innerText?.trim();
  return raw?.length > 50 ? raw : null;
}

/**
 * Get lesson and course metadata. The lesson title comes from the API;
 * the curriculum sidebar is the fallback (it is gone while the transcript panel is open).
 * @param {string|null} apiLessonTitle
 * @returns {{ lessonTitle: string, courseTitle: string, timestamp: string }}
 */
function getMetadata(apiLessonTitle) {
  const sidebarTitle = document.querySelector(CONFIG.CURRENT_LESSON_SELECTOR)?.innerText?.trim();
  const lessonTitle = apiLessonTitle || sidebarTitle || 'Unknown Lesson';
  const courseTitle = document.querySelector(CONFIG.COURSE_TITLE_SELECTOR)?.innerText?.trim() || 'Unknown Course';
  const timestamp = new Date().toLocaleString();
  return { lessonTitle, courseTitle, timestamp };
}

/**
 * Format transcript text according to user preferences
 * @param {string} text - Raw transcript text
 * @param {object} prefs - User preferences
 * @param {string|null} [apiLessonTitle]
 * @returns {string} Formatted text
 */
function formatTranscript(text, prefs, apiLessonTitle) {
  let output = text;

  if (prefs.format === 'markdown') {
    const meta = prefs.includeMetadata ? getMetadata(apiLessonTitle) : null;
    const heading = meta
      ? `## ${meta.lessonTitle}\n_${meta.courseTitle} — ${meta.timestamp}_\n\n`
      : '';
    output = `${heading}${text}`;
  } else if (prefs.format === 'json') {
    const meta = getMetadata(apiLessonTitle);
    output = JSON.stringify({
      transcript: text,
      lessonTitle: meta.lessonTitle,
      courseTitle: prefs.includeMetadata ? meta.courseTitle : undefined,
      timestamp: prefs.includeMetadata ? meta.timestamp : undefined,
    }, null, 2);
  } else {
    // plain text
    if (prefs.includeMetadata) {
      const meta = getMetadata(apiLessonTitle);
      output = `COURSE: ${meta.courseTitle}\nLESSON: ${meta.lessonTitle}\nDATE: ${meta.timestamp}\n---\n\n${text}`;
    }
  }

  return output;
}

/**
 * Copy text to clipboard
 * @param {string} text - Text to copy
 * @returns {Promise<boolean>} Success status
 */
async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.error('[UTC] Clipboard write failed:', err);
    return false;
  }
}

/**
 * Escape HTML to prevent XSS
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Show notification to user
 * @param {string} message - Message to display
 * @param {string} type - 'success', 'error', or 'info'
 * @param {number} duration - Duration in ms (default 3000)
 */
function showNotification(message, type = 'success', duration = 3000) {
  const notification = document.createElement('div');
  notification.className = `${CONFIG.EXTENSION_ID}-notification ${CONFIG.EXTENSION_ID}-${type}`;
  notification.innerHTML = `
    <div class="utc-notification-content">
      <span>${escapeHtml(message)}</span>
      <button class="utc-notification-close" aria-label="Close notification">✕</button>
    </div>
  `;

  document.body.appendChild(notification);

  notification.querySelector('.utc-notification-close').addEventListener('click', () => {
    notification.remove();
  });

  setTimeout(() => {
    if (notification.parentNode) {
      notification.remove();
    }
  }, duration);
}

/**
 * Set the copy button into a loading spinner state or restore it.
 * @param {boolean} loading
 */
function setButtonLoading(loading) {
  const btn = document.getElementById(`${CONFIG.EXTENSION_ID}-btn`);
  if (!btn) return;

  if (loading) {
    btn.disabled = true;
    btn.setAttribute('aria-label', 'Loading transcript…');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"
           class="ud-icon ud-icon-medium utc-spinner"
           fill="none" stroke="currentColor" stroke-width="2.5">
        <circle cx="12" cy="12" r="9" stroke-opacity="0.25"/>
        <path d="M12 3 a9 9 0 0 1 9 9" stroke-linecap="round"/>
      </svg>`;
  } else {
    btn.disabled = false;
    btn.setAttribute('aria-label', 'Copy transcript');
    btn.innerHTML = `
      <svg aria-label="Copy transcript" role="img" focusable="false"
           class="ud-icon ud-icon-medium" viewBox="0 0 24 24" fill="currentColor">
        <path d="M19 2h-4.18C14.4.84 13.3 0 12 0c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm7 18H5V4h2v3h10V4h2v16z"/>
      </svg>`;
  }
}

/**
 * Handle copy transcript button click.
 * Tries API first (silent, no sidebar needed), falls back to DOM.
 */
async function handleCopyTranscript() {
  setButtonLoading(true);

  try {
    // API approach — fast, silent, no UI side effects
    const { text, lessonTitle } = await fetchTranscriptFromApi();
    let rawText = text;

    // DOM fallback — works if sidebar is already open
    if (!rawText) {
      rawText = getTranscriptFromDom();
    }

    if (!rawText) {
      showNotification('No transcript available for this lesson.', 'error');
      return;
    }

    const prefs = await loadPrefs();
    // The section position is only needed when the output shows the lesson title
    let fullTitle = lessonTitle;
    if (lessonTitle && (prefs.includeMetadata || prefs.format === 'json')) {
      const position = await fetchSectionPosition();
      if (position) fullTitle = `${lessonTitle} (${position})`;
    }

    const formattedText = formatTranscript(rawText, prefs, fullTitle);
    const success = await copyToClipboard(formattedText);

    if (success) {
      const formatLabel = prefs.format === 'plain' ? 'Plain text' : prefs.format === 'markdown' ? 'Markdown' : 'JSON';
      showNotification(
        `✓ Transcript copied! (${rawText.length} chars · ${formatLabel})`,
        'success',
        2500
      );
    } else {
      showNotification('Failed to copy transcript. Please try again.', 'error');
    }
  } finally {
    setButtonLoading(false);
  }
}

/**
 * Create the "Copy Transcript" button wrapped in the same popper div
 * structure that all other control bar buttons use.
 * @returns {HTMLDivElement} The outer popper wrapper (direct child of control bar)
 */
function createCopyButton() {
  // Outer wrapper — matches every other button's container in the control bar
  const wrapper = document.createElement('div');
  wrapper.id = `${CONFIG.EXTENSION_ID}-wrapper`;
  wrapper.className = 'popper-module--popper--mM5Ie';

  // Button — exact same classes as the other control bar buttons (e.g. transcript-toggle)
  const button = document.createElement('button');
  button.id = `${CONFIG.EXTENSION_ID}-btn`;
  button.setAttribute('type', 'button');
  button.setAttribute('tabindex', '0');
  button.className = 'ud-btn ud-btn-small ud-btn-ghost ud-btn-text-sm control-bar-dropdown--trigger--FnmP- control-bar-dropdown--trigger-dark--ZK26r control-bar-dropdown--trigger-small--ogRJ4';

  // SVG icon — matches the ud-icon style of sibling buttons
  button.innerHTML = `
    <svg aria-label="Copy transcript" role="img" focusable="false" class="ud-icon ud-icon-medium" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 2h-4.18C14.4.84 13.3 0 12 0c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm7 18H5V4h2v3h10V4h2v16z"/>
    </svg>
  `;

  button.addEventListener('click', handleCopyTranscript);
  wrapper.appendChild(button);

  return wrapper;
}

let injectRetryCount = 0;
const MAX_RETRIES = 20;

// Track the lecture ID seen in the URL so we can detect SPA navigations
let currentLectureId = getLectureIdFromUrl();

/**
 * Extract lecture ID directly from the current URL (always up-to-date on SPA nav).
 * @returns {string|null}
 */
function getLectureIdFromUrl() {
  const match = window.location.pathname.match(/\/learn\/lecture\/(\d+)/);
  return match ? match[1] : null;
}

/**
 * Called whenever the URL changes (pushState / popstate).
 * If the lecture has changed, reset and re-inject the button.
 */
function onUrlChange() {
  const newLectureId = getLectureIdFromUrl();
  if (newLectureId && newLectureId !== currentLectureId) {
    console.log(`[UTC] Lecture changed: ${currentLectureId} → ${newLectureId}`);
    currentLectureId = newLectureId;
    injectRetryCount = 0;
    injectButton();
  }
}

/**
 * Inject the button into the control bar
 */
function injectButton() {
  // Already injected
  if (document.getElementById(`${CONFIG.EXTENSION_ID}-btn`)) {
    return;
  }

  const controlBar = document.querySelector(CONFIG.CONTROL_BAR_SELECTOR);

  if (!controlBar) {
    if (injectRetryCount < MAX_RETRIES) {
      injectRetryCount++;
      setTimeout(injectButton, 500);
    } else {
      console.warn('[UTC] Control bar not found after max retries');
    }
    return;
  }

  injectRetryCount = 0;

  // Find insertion point: before the theatre-mode (Expanded view) button's popper wrapper.
  // All buttons in the control bar are direct children wrapped in popper divs, so we
  // insert our wrapper div at the same level.
  const theatreBtn = controlBar.querySelector(CONFIG.FULLSCREEN_BTN_SELECTOR);

  if (theatreBtn) {
    // theatreBtn is the <button> — its parent is the popper wrapper div, which is a direct
    // child of the control bar. Insert our wrapper before that popper div.
    const theatreWrapper = theatreBtn.closest('[class*="popper-module--popper"]') || theatreBtn.parentElement;
    controlBar.insertBefore(createCopyButton(), theatreWrapper);
  } else {
    // Fallback: insert before the last child of the control bar
    controlBar.insertBefore(createCopyButton(), controlBar.lastElementChild);
  }

  console.log('[UTC] Copy Transcript button injected');
}

/**
 * Initialize extension
 */
function init() {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectButton);
  } else {
    injectButton();
  }

  // Re-inject if SPA navigation removes the button
  const observer = new MutationObserver(() => {
    if (!document.getElementById(`${CONFIG.EXTENSION_ID}-btn`)) {
      injectButton();
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: false,
  });

  // Detect SPA lecture changes via history.pushState (Udemy uses the History API)
  const originalPushState = history.pushState.bind(history);
  history.pushState = function (...args) {
    originalPushState(...args);
    onUrlChange();
  };

  // Also handle browser back/forward navigation
  window.addEventListener('popstate', onUrlChange);
}

// Start extension
if (window.location.hostname.includes('udemy.com')) {
  init();
}
