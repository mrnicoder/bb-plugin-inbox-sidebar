// Which tooltip a menu item gets: our four labels in both languages, anything else none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DICTS } from '../lib/i18n.ts';
import { menuItemTip, menuTipPosition, sameTipItem, scrollMovesAnchor } from '../lib/menu-tips.ts';

for (const lang of ['ru', 'en']) {
  const t = DICTS[lang];
  test(`${lang}: our menu items get their tip`, () => {
    assert.equal(menuItemTip(t.postpone, t), t.menuTipPostpone);
    assert.equal(menuItemTip(t.unpostpone, t), t.menuTipUnpostpone);
    assert.equal(menuItemTip(t.close, t), t.menuTipClose);
    assert.equal(menuItemTip(t.projectStyleMenu, t), t.menuTipStyle);
    assert.equal(menuItemTip(`  ${t.close}\n`, t), t.menuTipClose);
  });
  test(`${lang}: host items get none`, () => {
    for (const text of ['', 'Rename', 'Переименовать', t.archive, t.more, `${t.close} thread`]) {
      assert.equal(menuItemTip(text, t), null, text);
    }
  });
}

test('the four tips are distinct, non-empty sentences in each language', () => {
  for (const t of Object.values(DICTS)) {
    const tips = [t.menuTipPostpone, t.menuTipUnpostpone, t.menuTipClose, t.menuTipStyle];
    assert.equal(new Set(tips).size, 4);
    for (const tip of tips) assert.notEqual(tip.trim(), '');
  }
});

test('the exact texts of the spec', () => {
  assert.equal(DICTS.ru.unpostpone, 'Снять «Позже»');
  assert.equal(DICTS.ru.menuTipPostpone, 'Отложить, пока тред снова не спросит тебя');
  assert.equal(DICTS.en.menuTipUnpostpone, 'Put the thread back in its usual place');
});

test('tip position: right of the menu with a 4 px overlap, top 4 px above the item', () => {
  const pos = menuTipPosition({ top: 100 }, { left: 20, right: 200 }, 150, 1000);
  assert.deepEqual(pos, { left: 196, top: 96 });
});

test('tip position: mirrored left of the menu when it does not fit the viewport', () => {
  const pos = menuTipPosition({ top: 100 }, { left: 700, right: 880 }, 150, 1000);
  assert.deepEqual(pos, { left: 554, top: 96 });
  assert.equal(pos.left + 150, 704); // right edge = menu left + 4
});

test('tip position: exactly fitting width stays on the right', () => {
  assert.equal(menuTipPosition({ top: 0 }, { left: 0, right: 304 }, 700, 1000).left, 300);
});

test('scrollMovesAnchor: no anchor → false; document scroll → true; container holding the anchor → true; unrelated container → false', () => {
  const anchor = {};
  assert.equal(scrollMovesAnchor({ nodeType: 1, contains: () => true }, null), false);
  assert.equal(scrollMovesAnchor({ nodeType: 9, contains: () => false }, anchor), true);
  assert.equal(scrollMovesAnchor({ nodeType: 1, contains: () => true }, anchor), true);
  assert.equal(scrollMovesAnchor({ nodeType: 1, contains: () => false }, anchor), false);
});

test('sameTipItem: the swapped item with the same tip is found, otherwise null', () => {
  const t = DICTS.en;
  const tipOf = (text) => menuItemTip(text, t);
  assert.equal(sameTipItem(['Rename', t.close], tipOf, t.menuTipClose), t.close);
  assert.equal(sameTipItem([t.close, null], tipOf, t.menuTipClose), t.close);
  assert.equal(sameTipItem([null, null], tipOf, t.menuTipClose), null);
  assert.equal(sameTipItem([t.postpone, 'Rename'], tipOf, t.menuTipClose), null);
});
