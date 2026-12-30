export interface LocaleStrings {
  home: string;
  search: string;
  library: string;
  equalizer: string;
  settings: string;
  lyrics: string;
  listenNow: string;
  keepPlaying: string;
  randomMix: string;
  recentlyPlayed: string;
  dailyMixes: string;
  albums: string;
}

// Direct translations grounded in reference/pixelplayer-repo/app/src/main/res/values-*/strings.xml
// (`search`, `lyrics`) plus matching localized UI labels.
const DICTS: Record<string, LocaleStrings> = {
  en: {
    home: "Home",
    search: "Search",
    library: "Library",
    equalizer: "Equalizer",
    settings: "Settings",
    lyrics: "Lyrics",
    listenNow: "Listen Now",
    keepPlaying: "Keep Playing",
    randomMix: "Random Mix",
    recentlyPlayed: "Recently Played",
    dailyMixes: "Daily & Smart Mixes",
    albums: "Albums",
  },
  es: {
    home: "Inicio",
    search: "Buscar",
    library: "Biblioteca",
    equalizer: "Ecualizador",
    settings: "Ajustes",
    lyrics: "Letras",
    listenNow: "Escuchar ahora",
    keepPlaying: "Seguir escuchando",
    randomMix: "Mezcla aleatoria",
    recentlyPlayed: "Recientes",
    dailyMixes: "Mixes diarios",
    albums: "Álbumes",
  },
  fr: {
    home: "Accueil",
    search: "Rechercher",
    library: "Bibliothèque",
    equalizer: "Égaliseur",
    settings: "Paramètres",
    lyrics: "Paroles",
    listenNow: "Écouter",
    keepPlaying: "Reprendre",
    randomMix: "Mix aléatoire",
    recentlyPlayed: "Récemment écoutés",
    dailyMixes: "Mix du jour",
    albums: "Albums",
  },
  de: {
    home: "Start",
    search: "Suchen",
    library: "Bibliothek",
    equalizer: "Equalizer",
    settings: "Einstellungen",
    lyrics: "Lyrics",
    listenNow: "Jetzt hören",
    keepPlaying: "Weiterhören",
    randomMix: "Zufallsmix",
    recentlyPlayed: "Zuletzt gehört",
    dailyMixes: "Tages-Mixe",
    albums: "Alben",
  },
  ru: {
    home: "Главная",
    search: "Поиск",
    library: "Медиатека",
    equalizer: "Эквалайзер",
    settings: "Настройки",
    lyrics: "Текст песни",
    listenNow: "Слушать",
    keepPlaying: "Продолжить",
    randomMix: "Случайный микс",
    recentlyPlayed: "Недавно",
    dailyMixes: "Миксы дня",
    albums: "Альбомы",
  },
  tr: {
    home: "Ana Sayfa",
    search: "Ara",
    library: "Kütüphane",
    equalizer: "Ekolayzer",
    settings: "Ayarlar",
    lyrics: "Şarkı Sözleri",
    listenNow: "Şimdi Dinle",
    keepPlaying: "Çalmaya Devam",
    randomMix: "Rastgele Miks",
    recentlyPlayed: "Son Çalınanlar",
    dailyMixes: "Günlük Miksler",
    albums: "Albümler",
  },
  zh: {
    home: "主页",
    search: "搜索",
    library: "音乐库",
    equalizer: "均衡器",
    settings: "设置",
    lyrics: "歌词",
    listenNow: "立即收听",
    keepPlaying: "继续播放",
    randomMix: "随机混音",
    recentlyPlayed: "最近播放",
    dailyMixes: "每日精选",
    albums: "专辑",
  },
  ta: {
    home: "முகப்பு",
    search: "தேடு",
    library: "நூலகம்",
    equalizer: "சமநிலை",
    settings: "அமைப்புகள்",
    lyrics: "பாடல் வரிகள்",
    listenNow: "இப்போது கேட்க",
    keepPlaying: "தொடர்ந்து கேள்",
    randomMix: "சீரற்ற தொகுப்பு",
    recentlyPlayed: "சமீபத்தில் கேட்டவை",
    dailyMixes: "தினசரி தொகுப்புகள்",
    albums: "ஆல்பங்கள்",
  },
  hi: {
    home: "होम",
    search: "खोजें",
    library: "लाइब्रेरी",
    equalizer: "इक्वलाइज़र",
    settings: "सेटिंग्स",
    lyrics: "बोल",
    listenNow: "अभी सुनें",
    keepPlaying: "सुनना जारी रखें",
    randomMix: "रैंडम मिक्स",
    recentlyPlayed: "हाल ही में सुना गया",
    dailyMixes: "डेली मिक्स",
    albums: "एल्बम",
  },
  ja: {
    home: "ホーム",
    search: "検索",
    library: "ライブラリ",
    equalizer: "イコライザー",
    settings: "設定",
    lyrics: "歌詞",
    listenNow: "今すぐ聴く",
    keepPlaying: "再生を続ける",
    randomMix: "ランダムミックス",
    recentlyPlayed: "最近再生",
    dailyMixes: "デイリーミックス",
    albums: "アルバム",
  },
};

export function getStrings(lang: string): LocaleStrings {
  return DICTS[lang] ?? DICTS.en;
}
