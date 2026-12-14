import fs from 'fs';
import path from 'path';

import { act } from 'react';
import { Text } from 'react-native';
import renderer from 'react-test-renderer';

import LanguageSwitcher from '@/components/settings/LanguageSwitcher';
import i18n from '@/locales/i18n';

jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'en' }],
}));

const localesDir = path.join(process.cwd(), 'locales');
const localeCodes = fs
  .readdirSync(localesDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replace(/\.json$/, ''))
  .sort();

function load(code) {
  return JSON.parse(
    fs.readFileSync(path.join(localesDir, `${code}.json`), 'utf8')
  );
}

function flatten(object, prefix = '') {
  return Object.entries(object).reduce((flat, [key, value]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object')
      return { ...flat, ...flatten(value, fullKey) };
    return { ...flat, [fullKey]: value };
  }, {});
}

function placeholders(text) {
  return (text.match(/%\{\w+\}/g) || []).sort();
}

const english = flatten(load('en'));

describe('locale files', () => {
  it('include Nepali', () => {
    expect(localeCodes).toContain('ne');
  });

  it.each(localeCodes)('%s has exactly the keys of en.json', (code) => {
    expect(Object.keys(flatten(load(code))).sort()).toEqual(
      Object.keys(english).sort()
    );
  });

  it.each(localeCodes)('%s keeps the placeholders of en.json', (code) => {
    const locale = flatten(load(code));
    Object.entries(english).forEach(([key, text]) => {
      expect([key, placeholders(locale[key])]).toEqual([
        key,
        placeholders(text),
      ]);
    });
  });

  it.each(localeCodes)('%s is registered with i18n', (code) => {
    expect(i18n.translations[code]).toBeDefined();
  });
});

describe('LanguageSwitcher', () => {
  it('offers every locale file and switches to Nepali', async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(<LanguageSwitcher />);
    });

    const labels = () =>
      tree.root.findAllByType(Text).map((node) => node.props.children);
    expect(labels()).toEqual([
      'English',
      'Deutsch',
      'Español',
      'Ikinyarwanda',
      'नेपाली',
    ]);
    expect(labels()).toHaveLength(localeCodes.length);

    const nepali = tree.root
      .findAllByType(Text)
      .find((node) => node.props.children === 'नेपाली');
    let pressable = nepali;
    while (typeof pressable.props.onPress !== 'function')
      pressable = pressable.parent;
    await act(async () => {
      pressable.props.onPress();
    });

    expect(i18n.locale).toBe('ne');
    expect(i18n.t('userSettings.language')).toBe('भाषा');

    await act(async () => {
      i18n.locale = 'en';
      tree.unmount();
    });
  });
});
