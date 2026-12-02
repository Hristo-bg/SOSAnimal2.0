import { CURRENT_POLICY_VERSION, type Locale } from './constants';

// DRAFT TEXT. A lawyer must review it, and the data controller details must be filled in, before launch.
export interface PolicyDocument {
  id: 'terms' | 'privacy' | 'welfare';
  title: string;
  sections: { heading: string; body: string }[];
}

export interface PolicySet {
  version: string;
  rules: string[];
  documents: PolicyDocument[];
}

const doc = (id: PolicyDocument['id'], title: string, sections: [string, string][]): PolicyDocument => ({
  id,
  title,
  sections: sections.map(([heading, body]) => ({ heading, body }))
});

export const POLICIES: Record<Locale, PolicySet> = {
  bg: {
    version: CURRENT_POLICY_VERSION,
    rules: [
      'Забранени са фалшиви и шеговити сигнали.',
      'Забранени са снимки, показващи или поощряващи жестокост към животни.',
      'Забранено е публикуването на лични данни на други хора (имена, адреси, регистрационни номера, лица).',
      'При съмнение за бяс или опасно диво животно не приближавайте. Обадете се на 112 или на общинските и ветеринарните власти (БАБХ).',
      'SOS Животни не е спешна служба и не гарантира, че екип ще се отзове.'
    ],
    documents: [
      doc('terms', 'Общи условия', [
        ['Услугата', 'SOS Животни свързва хора, които съобщават за пострадали животни, с проверени спасителни организации. Услугата не замества 112, ветеринарен лекар или компетентните власти и не гарантира реакция.'],
        ['Профил', 'Нужни са потвърден имейл и приети правила. Отговаряте за пазенето на паролата си.'],
        ['Забранено поведение', 'Фалшиви сигнали, тормоз, качване на чужди лични данни и съдържание с жестокост водят до спиране на профила и при нужда до сигнал до властите.'],
        ['Организации', 'Организациите се одобряват след проверка на ЕИК/БУЛСТАТ. Те носят отговорност за действията на своите спасители.'],
        ['Отговорност', 'Оценката от изкуствен интелект е ориентировъчна и не е диагноза. Действате на своя отговорност и не се излагайте на опасност.'],
        ['Приложимо право', 'Прилага се правото на Република България.']
      ]),
      doc('privacy', 'Политика за поверителност (GDPR)', [
        ['Администратор', '[Попълнете наименование, адрес и имейл за контакт на администратора на лични данни преди пускане.]'],
        ['Какви данни', 'Имейл, име, хеш на парола, местоположение на сигнала, снимки, описание, по желание телефон, IP адрес в дневниците за сигурност.'],
        ['Защо и на какво основание', 'За изпълнение на услугата (чл. 6, пар. 1, б. „б“) и за легитимен интерес от защита срещу злоупотреби (б. „е“).'],
        ['Снимки', 'EXIF и GPS метаданните се премахват, а изображението се преоразмерява, преди да бъде съхранено. Снимката се изпраща до доставчик на изкуствен интелект за анализ, когато такъв е включен.'],
        ['Получатели', 'Проверените спасителни организации виждат сигнала и телефона. Обработващи: хостинг, база данни, имейл и AI доставчици. Данни не се продават.'],
        ['Срок', 'Сигналите се пазят до 24 месеца, дневниците за сигурност до 12 месеца, профилът до изтриването му.'],
        ['Вашите права', 'Достъп, коригиране, изтриване, ограничаване, преносимост и възражение. Пишете на администратора. Имате право на жалба до Комисията за защита на личните данни (КЗЛД).']
      ]),
      doc('welfare', 'Правила за сигнали за животни', [
        ['Подавайте истина', 'Съобщавайте само за това, което виждате в момента, с точно местоположение.'],
        ['Без жестокост', 'Не качвайте съдържание, прославящо насилие. Не наранявайте и не местете животно заради снимка.'],
        ['Без лични данни', 'Не снимайте хора, домове и регистрационни номера. Обвинения срещу конкретни лица отправяйте към полицията, не тук.'],
        ['Опасност', 'Бяс, диви хищници, змии, трафик на пътя: дръжте разстояние и се обадете на 112.'],
        ['Мъртви животни', 'Не ги пипайте. Общината отговаря за събирането им.']
      ])
    ]
  },
  en: {
    version: CURRENT_POLICY_VERSION,
    rules: [
      'False or prank signals are forbidden.',
      'Photos that show or encourage cruelty to animals are forbidden.',
      'Publishing other people’s personal data (names, addresses, number plates, faces) is forbidden.',
      'If you suspect rabies or dangerous wildlife, keep away. Call 112 or the municipal and veterinary authorities (Bulgarian Food Safety Agency).',
      'SOS Animal is not an emergency service and does not guarantee that a team will attend.'
    ],
    documents: [
      doc('terms', 'Terms of use', [
        ['The service', 'SOS Animal connects people who report injured animals with verified rescue organisations. It does not replace 112, a veterinarian or the authorities, and it does not guarantee a response.'],
        ['Account', 'A verified email and accepted rules are required. You are responsible for keeping your password safe.'],
        ['Forbidden conduct', 'False signals, harassment, other people’s personal data and cruelty content lead to suspension and, where needed, a report to the authorities.'],
        ['Organisations', 'Organisations are approved after an EIK/BULSTAT check and are responsible for the actions of their rescuers.'],
        ['Liability', 'The AI assessment is indicative and is not a diagnosis. You act at your own risk; do not put yourself in danger.'],
        ['Law', 'The law of the Republic of Bulgaria applies.']
      ]),
      doc('privacy', 'Privacy policy (GDPR)', [
        ['Controller', '[Fill in the data controller’s name, address and contact email before launch.]'],
        ['Data collected', 'Email, name, password hash, signal location, photos, description, optional phone number, IP address in security logs.'],
        ['Purpose and legal basis', 'To provide the service (Art. 6(1)(b)) and our legitimate interest in preventing abuse (Art. 6(1)(f)).'],
        ['Photos', 'EXIF and GPS metadata are removed and the image is resized before storage. When enabled, the photo is sent to an AI provider for analysis.'],
        ['Recipients', 'Verified rescue organisations see the signal and phone number. Processors: hosting, database, email and AI providers. Data is not sold.'],
        ['Retention', 'Signals up to 24 months, security logs up to 12 months, the account until it is deleted.'],
        ['Your rights', 'Access, rectification, erasure, restriction, portability and objection. Write to the controller. You may complain to the Commission for Personal Data Protection (CPDP/KZLD).']
      ]),
      doc('welfare', 'Animal welfare reporting rules', [
        ['Report the truth', 'Report only what you see now, with an accurate location.'],
        ['No cruelty', 'Do not upload content that glorifies violence. Never hurt or move an animal for a photo.'],
        ['No personal data', 'Do not photograph people, homes or number plates. Take accusations against individuals to the police, not here.'],
        ['Danger', 'Rabies, wild predators, snakes, road traffic: keep your distance and call 112.'],
        ['Dead animals', 'Do not touch them. The municipality is responsible for collection.']
      ])
    ]
  }
};
