import { Languages } from 'lucide-react';
import { UI_LANGUAGES, translate, type UiLanguage } from './i18n';

export default function LanguagePicker({ language, onChange }: {
  language: UiLanguage;
  onChange: (language: UiLanguage) => void;
}) {
  return (
    <label className="language-picker">
      <Languages size={15} aria-hidden="true" />
      <span className="sr-only">{translate(language, 'Choose language')}</span>
      <select
        aria-label={translate(language, 'Choose language')}
        value={language}
        onChange={(event) => {
          const option = UI_LANGUAGES.find((item) => item.code === event.target.value);
          if (option) onChange(option.code);
        }}
      >
        {UI_LANGUAGES.map((option) => <option value={option.code} key={option.code}>{option.label}</option>)}
      </select>
    </label>
  );
}
