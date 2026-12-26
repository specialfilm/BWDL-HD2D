import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tagHtml } from '../src/citytags.js';

test('delegated cities get a separate marker without changing the owner label', () => {
  const normal = tagHtml('襄阳', '孙策', { mine: true, count: 2 });
  const delegated = tagHtml('襄阳', '孙策', { mine: true, count: 2, delegated: true });

  assert.equal(normal, '襄阳<small>孙策·2将</small>');
  assert.equal(delegated, '襄阳<span class="ctag-delegated-mark" title="玩家委任城市">委</span><small>孙策·2将</small>');
});
