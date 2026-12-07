import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { translate, type UiLanguage } from './i18n';

const SPEECH_LANGUAGES: Record<UiLanguage, string> = {
  gu: 'gu-IN',
  hi: 'hi-IN',
  en: 'en-IN',
};

const VOICE_NOT_FOUND: Record<UiLanguage, string> = {
  gu: 'A Gujarati voice is not available on this device. Add a Gujarati speech voice in your device settings, then try again.',
  hi: 'A Hindi voice is not available on this device. Add a Hindi speech voice in your device settings, then try again.',
  en: 'An English voice is not available on this device. Add an English speech voice in your device settings, then try again.',
};

export default function HelpGuide({ language, steps }: {
  language: UiLanguage;
  steps: string[];
}) {
  const [speaking, setSpeaking] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(false);
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [language]);

  function toggleSpeech() {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      setMessage(translate(language, 'Voice help is not available in this browser.'));
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const languagePrefix = SPEECH_LANGUAGES[language].split('-')[0].toLowerCase();
    const voice = window.speechSynthesis.getVoices().find((item) =>
      item.lang.toLowerCase().split('-')[0] === languagePrefix,
    );
    if (!voice) {
      setMessage(translate(language, VOICE_NOT_FOUND[language]));
      return;
    }
    const utterance = new SpeechSynthesisUtterance(steps.join('. '));
    utterance.voice = voice;
    utterance.lang = voice.lang || SPEECH_LANGUAGES[language];
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => {
      setSpeaking(false);
      setMessage(translate(language, 'Voice help is not available in this browser.'));
    };
    setMessage('');
    setSpeaking(true);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  return (
    <section className="help-guide" aria-label={translate(language, 'Quick help')}>
      <header>
        <b>{translate(language, 'Quick help')}</b>
        <button type="button" className="button secondary compact" onClick={toggleSpeech}>
          {speaking ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
          {translate(language, speaking ? 'Stop voice guide' : 'Listen to steps')}
        </button>
      </header>
      <ol>{steps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}</ol>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
