import { useTranslation } from 'react-i18next';
import { useEffect } from 'react';

export default function LanguageToggle() {
  const { i18n } = useTranslation();
  const isArabic = i18n.language === 'ar';

  useEffect(() => {
    document.documentElement.dir  = isArabic ? 'rtl' : 'ltr';
    document.documentElement.lang = isArabic ? 'ar'  : 'en';
  }, [isArabic]);

  const toggle = () => i18n.changeLanguage(isArabic ? 'en' : 'ar');

  return (
    <button className="lang-toggle" onClick={toggle} title="Switch language / تغيير اللغة">
      <span style={{ fontFamily: isArabic ? 'Inter' : 'IBM Plex Arabic', fontSize: 13 }}>
        {isArabic ? 'EN' : 'ع'}
      </span>
      <span>{isArabic ? 'English' : 'العربية'}</span>
    </button>
  );
}
