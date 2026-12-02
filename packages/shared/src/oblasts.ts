// ISO 3166-2:BG codes. Coordinates are the oblast centre town. Municipalities are the major ones, "bg/en".
const RAW = [
  ['01', 'Благоевград/Blagoevgrad', 42.02, 23.1, 'Благоевград/Blagoevgrad|Банско/Bansko|Петрич/Petrich|Сандански/Sandanski|Гоце Делчев/Gotse Delchev'],
  ['02', 'Бургас/Burgas', 42.5, 27.47, 'Бургас/Burgas|Несебър/Nesebar|Айтос/Aytos|Карнобат/Karnobat|Поморие/Pomorie'],
  ['03', 'Варна/Varna', 43.21, 27.91, 'Варна/Varna|Аксаково/Aksakovo|Провадия/Provadia|Девня/Devnya'],
  ['04', 'Велико Търново/Veliko Tarnovo', 43.08, 25.63, 'Велико Търново/Veliko Tarnovo|Горна Оряховица/Gorna Oryahovitsa|Свищов/Svishtov|Павликени/Pavlikeni'],
  ['05', 'Видин/Vidin', 43.99, 22.88, 'Видин/Vidin|Белоградчик/Belogradchik|Кула/Kula'],
  ['06', 'Враца/Vratsa', 43.21, 23.55, 'Враца/Vratsa|Бяла Слатина/Byala Slatina|Козлодуй/Kozloduy|Мездра/Mezdra'],
  ['07', 'Габрово/Gabrovo', 42.87, 25.33, 'Габрово/Gabrovo|Севлиево/Sevlievo|Трявна/Tryavna|Дряново/Dryanovo'],
  ['08', 'Добрич/Dobrich', 43.57, 27.83, 'Добрич/Dobrich|Балчик/Balchik|Каварна/Kavarna|Генерал Тошево/General Toshevo'],
  ['09', 'Кърджали/Kardzhali', 41.64, 25.37, 'Кърджали/Kardzhali|Момчилград/Momchilgrad|Крумовград/Krumovgrad'],
  ['10', 'Кюстендил/Kyustendil', 42.28, 22.69, 'Кюстендил/Kyustendil|Дупница/Dupnitsa|Бобов дол/Bobov Dol'],
  ['11', 'Ловеч/Lovech', 43.14, 24.72, 'Ловеч/Lovech|Троян/Troyan|Тетевен/Teteven|Луковит/Lukovit'],
  ['12', 'Монтана/Montana', 43.41, 23.23, 'Монтана/Montana|Лом/Lom|Берковица/Berkovitsa'],
  ['13', 'Пазарджик/Pazardzhik', 42.2, 24.33, 'Пазарджик/Pazardzhik|Велинград/Velingrad|Панагюрище/Panagyurishte|Пещера/Peshtera'],
  ['14', 'Перник/Pernik', 42.6, 23.03, 'Перник/Pernik|Радомир/Radomir|Брезник/Breznik'],
  ['15', 'Плевен/Pleven', 43.41, 24.62, 'Плевен/Pleven|Червен бряг/Cherven Bryag|Кнежа/Knezha|Левски/Levski'],
  ['16', 'Пловдив/Plovdiv', 42.14, 24.75, 'Пловдив/Plovdiv|Асеновград/Asenovgrad|Карлово/Karlovo|Родопи/Rodopi|Марица/Maritsa'],
  ['17', 'Разград/Razgrad', 43.53, 26.52, 'Разград/Razgrad|Исперих/Isperih|Кубрат/Kubrat'],
  ['18', 'Русе/Ruse', 43.85, 25.97, 'Русе/Ruse|Бяла/Byala|Ветово/Vetovo'],
  ['19', 'Силистра/Silistra', 44.12, 27.26, 'Силистра/Silistra|Тутракан/Tutrakan|Дулово/Dulovo'],
  ['20', 'Сливен/Sliven', 42.68, 26.32, 'Сливен/Sliven|Нова Загора/Nova Zagora|Котел/Kotel'],
  ['21', 'Смолян/Smolyan', 41.58, 24.71, 'Смолян/Smolyan|Девин/Devin|Мадан/Madan|Чепеларе/Chepelare'],
  ['22', 'София-град/Sofia City', 42.7, 23.32, 'Столична община/Sofia Municipality'],
  ['23', 'Софийска област/Sofia Province', 42.5, 23.75, 'Ботевград/Botevgrad|Самоков/Samokov|Своге/Svoge|Елин Пелин/Elin Pelin|Костинброд/Kostinbrod'],
  ['24', 'Стара Загора/Stara Zagora', 42.43, 25.64, 'Стара Загора/Stara Zagora|Казанлък/Kazanlak|Раднево/Radnevo|Чирпан/Chirpan'],
  ['25', 'Търговище/Targovishte', 43.25, 26.57, 'Търговище/Targovishte|Попово/Popovo|Омуртаг/Omurtag'],
  ['26', 'Хасково/Haskovo', 41.93, 25.56, 'Хасково/Haskovo|Димитровград/Dimitrovgrad|Свиленград/Svilengrad|Харманли/Harmanli'],
  ['27', 'Шумен/Shumen', 43.27, 26.92, 'Шумен/Shumen|Нови пазар/Novi Pazar|Велики Преслав/Veliki Preslav'],
  ['28', 'Ямбол/Yambol', 42.48, 26.5, 'Ямбол/Yambol|Елхово/Elhovo|Тунджа/Tundzha']
] as const;

const pair = (s: string) => {
  const [bg, en] = s.split('/') as [string, string];
  return { bg, en };
};

export const OBLASTS = RAW.map(([n, name, lat, lng, municipalities]) => ({
  code: `BG-${n}`,
  ...pair(name),
  lat,
  lng,
  municipalities: municipalities.split('|').map(pair)
}));

export const OBLAST_CODES = OBLASTS.map((o) => o.code) as [string, ...string[]];

export const oblastName = (code: string, locale: 'bg' | 'en') => OBLASTS.find((o) => o.code === code)?.[locale] ?? code;

/** Nearest oblast centre. A suggestion only; the reporter can change it. */
export function nearestOblast(lat: number, lng: number): string {
  const d = (o: { lat: number; lng: number }) => (o.lat - lat) ** 2 + ((o.lng - lng) * 0.73) ** 2;
  return OBLASTS.reduce((best, o) => (d(o) < d(best) ? o : best)).code;
}
