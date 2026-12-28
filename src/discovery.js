// Official source discovery for the morning briefing.
// Pure ES module: no fetch, timers, random values or Node APIs. The Worker
// session that collects feeds owns all network access.

const MAX_CANDIDATES = 6;
const MAX_TERMS = 48;
const OFFICIAL_HOME = "@official-home";

const SEOUL_HOME = "https://news.seoul.go.kr";
const SEOUL_CATEGORIES = {
  safe: "안전",
  traffic: "교통",
  env: "환경",
  economy: "경제",
  welfare: "복지",
  culture: "문화",
};

const SOURCES = {
  nasaTechnology: {
    url: "https://www.nasa.gov/technology/feed/",
    name: "NASA 기술 뉴스",
    proof: "https://www.nasa.gov/technology/feed/",
    domestic: false,
  },
  nasaArtemis: {
    url: "https://www.nasa.gov/missions/artemis/feed/",
    name: "NASA 아르테미스 임무",
    proof: "https://www.nasa.gov/missions/artemis/feed/",
    domestic: false,
  },
  mfds: {
    url: "https://www.mfds.go.kr/www/rss/brd.do?brdId=ntc0021",
    name: "식품의약품안전처 의약품·신약 피드",
    proof: "https://www.mfds.go.kr/www/rss/list.do",
    domestic: true,
  },
  ema: {
    url: "https://www.ema.europa.eu/en/new-human-medicine-new.xml",
    name: "유럽의약품청(EMA) 신약 피드",
    proof: "https://www.ema.europa.eu/en/new-human-medicine-new.xml",
    domestic: false,
  },
  mcee: {
    url: "https://www.mcee.go.kr/home/web/board/rss.do?menuId=10598&boardMasterId=939",
    name: "기후·에너지·환경 공식 피드",
    proof: "https://www.mcee.go.kr/home/web/board/rss.do?menuId=10598&boardMasterId=939",
    domestic: true,
  },
  lgEnergy: {
    url: "https://news.lgensol.com/feed/",
    name: "LG에너지솔루션 뉴스룸",
    proof: "https://news.lgensol.com/feed/",
    domestic: true,
  },
  posco: {
    url: (keyword) => `https://newsroom.posco.com/kr/?feed=rss2&s=${encodeURIComponent(keyword)}`,
    name: "포스코 뉴스룸",
    proof: "https://newsroom.posco.com/kr/",
    domestic: true,
  },
  samsung: {
    url: "https://news.samsung.com/kr/feed",
    name: "삼성전자 뉴스룸",
    proof: "https://news.samsung.com/kr/feed",
    domestic: true,
  },
  federalReserve: {
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
    name: "미국 연방준비제도 보도자료",
    proof: "https://www.federalreserve.gov/feeds/press_all.xml",
    domestic: false,
  },
};

const BASE_FEEDS = [
  {
    id: "nasa",
    name: "NASA",
    url: "https://www.nasa.gov/feed/",
    domestic: false,
    themes: ["space"],
  },
  {
    id: "mit-ai",
    name: "MIT AI",
    url: "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml",
    domestic: false,
    themes: ["ai"],
  },
  {
    id: "mit-engineering",
    name: "MIT Engineering",
    url: "https://news.mit.edu/rss/school/engineering",
    domestic: false,
    themes: ["tech"],
  },
  {
    id: "esa-social",
    name: "ESA · Bluesky",
    url: "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss",
    domestic: false,
    themes: ["space"],
  },
  {
    id: "ai2-social",
    name: "Ai2 · Bluesky",
    url: "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss",
    domestic: false,
    themes: ["ai"],
  },
  {
    id: "usgs-earthquake",
    name: "USGS 지진 정보",
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom",
    domestic: false,
    themes: ["earthquake"],
  },
  {
    id: "kaist-ee",
    name: "KAIST 전기및전자공학부 연구성과",
    url: "https://ee.kaist.ac.kr/research-achieve/feed/",
    domestic: true,
    themes: ["tech"],
  },
  {
    id: "msit-press",
    name: "과학기술정보통신부 보도자료",
    url: "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94",
    domestic: true,
    themes: ["tech"],
  },
  {
    id: "mois-press",
    name: "행정안전부 보도자료",
    url: "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012",
    domestic: true,
    themes: ["earthquake", "disaster"],
  },
];

const THEME_SEOUL = {
  bio: "economy",
  space: "economy",
  ai: "economy",
  transport: "traffic",
  earthquake: "safe",
  disaster: "safe",
  battery: "economy",
  climate: "env",
  environment: "env",
  interest: "economy",
  welfare: "welfare",
  culture: "culture",
  tech: "economy",
};

const DEDICATED = {
  bio: ["mfds", "ema"],
  space: ["nasaTechnology", "nasaArtemis"],
  ai: ["samsung"],
  tech: ["samsung"],
  battery: ["lgEnergy", "posco"],
  climate: ["mcee"],
  environment: ["mcee"],
  interest: ["federalReserve"],
};

const BIO_NEW_DRUG_TERMS = [
  "바이오 신약",
  "바이오신약",
  "바이오의약품",
  "바이오 의약품",
  "신약",
  "biopharmaceutical",
  "biologic",
  "new drug",
  "novel drug",
];

const BIO_TERMS = [
  "바이오",
  "바이오 신약",
  "바이오신약",
  "바이오의약품",
  "신약",
  "biopharmaceutical",
  "biologic",
];

const SPACE_TERMS = [
  "우주",
  "우주 탐사",
  "우주 개발",
  "우주항공",
  "인공위성",
  "위성",
  "로켓",
  "발사",
  "탐사선",
  "우주선",
  "Artemis",
  "아르테미스",
  "space",
  "spacecraft",
  "satellite",
  "lunar",
  "mars",
  "rocket",
  "orbit",
  "telescope",
];

const AI_TERMS = [
  "AI",
  "인공지능",
  "머신러닝",
  "딥러닝",
  "신경망",
  "생성형 AI",
  "생성형",
  "언어모델",
  "LLM",
  "챗GPT",
  "artificial intelligence",
  "machine learning",
  "deep learning",
  "neural network",
  "large language model",
];

const EV_TERMS = [
  "전기차",
  "전기 자동차",
  "전기차 충전",
  "EV",
  "electric vehicle",
  "electric cars",
];

const AUTONOMOUS_TERMS = [
  "자율주행",
  "자율주행차",
  "autonomous driving",
  "self-driving",
  "autonomous vehicle",
  "driverless",
];

const TRANSIT_CARD_TERMS = [
  "기후동행카드",
  "기후 동행 카드",
  "Climate Card",
  "기후동행카드 승차권",
];

const EARTHQUAKE_TERMS = [
  "지진",
  "지진 발생",
  "지진계",
  "여진",
  "earthquake",
  "earthquakes",
  "seismic",
  "tremor",
  "aftershock",
];

const WILDFIRE_TERMS = ["산불", "산불 발생", "산불 진화", "wildfire", "forest fire"];

const SEMICONDUCTOR_TERMS = [
  "반도체",
  "반도체 공정",
  "반도체 산업",
  "메모리 반도체",
  "파운드리",
  "semiconductor",
  "semiconductors",
  "foundry",
];

const INTEREST_TERMS = [
  "금리",
  "기준금리",
  "금리 인상",
  "금리 인하",
  "정책금리",
  "interest rate",
  "policy rate",
  "base rate",
];

const FINE_DUST_TERMS = [
  "미세먼지",
  "초미세먼지",
  "PM2.5",
  "fine dust",
  "particulate matter",
  "particulate matter 2.5",
];

const PROFILES = {
  "바이오 신약": { theme: "bio", seoulQuery: "바이오", terms: BIO_NEW_DRUG_TERMS },
  "바이오신약": { theme: "bio", seoulQuery: "바이오", terms: BIO_NEW_DRUG_TERMS },
  "바이오의약품": {
    theme: "bio",
    seoulQuery: "바이오",
    terms: ["바이오의약품", "바이오 의약품", ...BIO_NEW_DRUG_TERMS],
  },
  "신약": { theme: "bio", seoulQuery: "바이오", terms: ["신약", ...BIO_NEW_DRUG_TERMS] },
  "바이오": { theme: "bio", seoulQuery: "바이오", terms: BIO_TERMS },
  "백신": {
    theme: "bio",
    seoulQuery: "바이오",
    terms: ["백신", "백신 접종", "예방 접종", "vaccine", "vaccination"],
  },
  "제약": {
    theme: "bio",
    seoulQuery: "바이오",
    terms: ["제약", "제약 산업", "제약 회사", "pharma", "pharmaceutical"],
  },
  "의약품": {
    theme: "bio",
    seoulQuery: "바이오",
    terms: ["의약품", "의약품 허가", "신약", "drug", "pharmaceutical"],
  },
  "유전체": {
    theme: "bio",
    seoulQuery: "바이오",
    terms: ["유전체", "유전체 분석", "genome", "genomic"],
  },

  "우주": { theme: "space", seoulQuery: "우주", terms: SPACE_TERMS },
  "우주항공": {
    theme: "space",
    seoulQuery: "우주항공",
    terms: ["우주항공", "우주 탐사", "우주 개발", "인공위성", "위성", "space", "spacecraft", "satellite"],
  },
  "인공위성": {
    theme: "space",
    seoulQuery: "인공위성",
    terms: ["인공위성", "위성", "satellite", "spacecraft", "궤도", "orbit"],
  },
  "위성": {
    theme: "space",
    seoulQuery: "위성",
    terms: ["위성", "인공위성", "satellite", "spacecraft", "궤도", "orbit"],
  },
  "달 탐사": {
    theme: "space",
    seoulQuery: "달 탐사",
    terms: ["달 탐사", "달착륙", "달 착륙", "lunar", "moon"],
  },
  "아르테미스": {
    theme: "space",
    seoulQuery: "아르테미스",
    terms: ["아르테미스", "Artemis", "달 착륙", "달 탐사", "lunar"],
  },

  "AI": { theme: "ai", seoulQuery: "인공지능", terms: AI_TERMS },
  "인공지능": { theme: "ai", seoulQuery: "인공지능", terms: ["인공지능", ...AI_TERMS] },
  "머신러닝": {
    theme: "ai",
    seoulQuery: "머신러닝",
    terms: ["머신러닝", "machine learning", "AI", "인공지능", "neural network"],
  },
  "딥러닝": {
    theme: "ai",
    seoulQuery: "딥러닝",
    terms: ["딥러닝", "deep learning", "AI", "인공지능", "neural network"],
  },
  "신경망": {
    theme: "ai",
    seoulQuery: "신경망",
    terms: ["신경망", "neural network", "AI", "인공지능"],
  },
  "생성형 AI": {
    theme: "ai",
    seoulQuery: "생성형 AI",
    terms: ["생성형 AI", "생성형", "인공지능", "LLM", "large language model"],
  },
  "LLM": {
    theme: "ai",
    seoulQuery: "LLM",
    terms: ["LLM", "large language model", "생성형 AI", "인공지능"],
  },
  "챗GPT": {
    theme: "ai",
    seoulQuery: "챗GPT",
    terms: ["챗GPT", "ChatGPT", "생성형 AI", "인공지능", "LLM"],
  },

  "전기차": { theme: "transport", seoulQuery: "전기차", terms: EV_TERMS },
  "전기 자동차": { theme: "transport", seoulQuery: "전기 자동차", terms: EV_TERMS },
  "EV": {
    theme: "transport",
    seoulQuery: "EV",
    terms: ["EV", "전기차", "전기 자동차", "electric vehicle", "electric cars"],
  },
  "전기차 충전": {
    theme: "transport",
    seoulQuery: "전기차 충전",
    terms: ["전기차 충전", "전기차", "EV", "electric vehicle", "electric vehicle charging"],
  },
  "자율주행": {
    theme: "transport",
    seoulQuery: "자율주행",
    terms: AUTONOMOUS_TERMS,
  },
  "기후동행카드": {
    theme: "transport",
    seoulQuery: "기후동행카드",
    terms: TRANSIT_CARD_TERMS,
  },
  "지하철": {
    theme: "transport",
    seoulQuery: "지하철",
    terms: ["지하철", "지하철 노선", "지하철 운행", "subway", "metro", "underground railway"],
  },
  "버스": {
    theme: "transport",
    seoulQuery: "버스",
    terms: ["버스", "버스 노선", "버스 운행", "시내버스", "광역버스", "bus", "buses"],
  },
  "교통": {
    theme: "transport",
    seoulQuery: "교통",
    terms: ["교통", "교통 정책", "교통 체계", "교통 수요", "transportation", "traffic"],
  },

  "지진": { theme: "earthquake", seoulQuery: "지진", terms: EARTHQUAKE_TERMS },
  "지진계": {
    theme: "earthquake",
    seoulQuery: "지진계",
    terms: ["지진계", "지진 관측", "지진", "earthquake", "seismic"],
  },
  "산불": { theme: "disaster", seoulQuery: "산불", terms: WILDFIRE_TERMS },
  "재난": {
    theme: "disaster",
    seoulQuery: "재난",
    terms: ["재난", "재난 대응", "재난 관리", "disaster", "emergency"],
  },
  "화재": {
    theme: "disaster",
    seoulQuery: "화재",
    terms: ["화재", "화재 발생", "화재 진압", "fire", "fire safety"],
  },

  "배터리": {
    theme: "battery",
    seoulQuery: "배터리",
    terms: ["배터리", "배터리 산업", "배터리 기술", "2차전지", "리튬이온", "battery", "lithium-ion", "storage battery"],
  },
  "2차전지": {
    theme: "battery",
    seoulQuery: "2차전지",
    terms: ["2차전지", "배터리", "리튬이온", "battery", "lithium-ion"],
  },
  "리튬": {
    theme: "battery",
    seoulQuery: "리튬",
    terms: ["리튬", "리튬이온", "배터리", "battery", "lithium"],
  },

  "기후": {
    theme: "climate",
    seoulQuery: "기후",
    terms: ["기후", "기후변화", "기후 위기", "climate", "climate change", "global warming"],
  },
  "기후변화": {
    theme: "climate",
    seoulQuery: "기후변화",
    terms: ["기후변화", "기후", "climate change", "climate", "global warming"],
  },
  "탄소중립": {
    theme: "climate",
    seoulQuery: "탄소중립",
    terms: ["탄소중립", "탄소 중립", "climate neutrality", "carbon neutral"],
  },
  "온실가스": {
    theme: "climate",
    seoulQuery: "온실가스",
    terms: ["온실가스", "온실가스 배출", "greenhouse gas", "greenhouse gases"],
  },
  "미세먼지": { theme: "environment", seoulQuery: "미세먼지", terms: FINE_DUST_TERMS },
  "초미세먼지": {
    theme: "environment",
    seoulQuery: "초미세먼지",
    terms: ["초미세먼지", "미세먼지", "PM2.5", "fine dust", "particulate matter 2.5"],
  },

  "금리": { theme: "interest", seoulQuery: "금리", terms: INTEREST_TERMS },
  "기준금리": {
    theme: "interest",
    seoulQuery: "기준금리",
    terms: ["기준금리", "금리", "정책금리", "interest rate", "policy rate", "base rate"],
  },

  "복지": {
    theme: "welfare",
    seoulQuery: "복지",
    terms: ["복지", "복지 정책", "취약계층", "돌봄", "welfare", "social welfare"],
  },
  "문화": {
    theme: "culture",
    seoulQuery: "문화",
    terms: ["문화", "문화 행사", "문화 예술", "culture", "arts"],
  },
  "최신 기술": {
    theme: "tech",
    seoulQuery: "최신 기술",
    terms: ["최신 기술", "신기술", "기술 발전", "기술 개발", "반도체", "인공지능", "로봇", "양자 컴퓨팅", "배터리", "technology", "technologies", "robotics", "semiconductor", "tech news"],
  },
  "반도체": { theme: "tech", seoulQuery: "반도체", terms: SEMICONDUCTOR_TERMS },
  "양자": {
    theme: "tech",
    seoulQuery: "양자",
    terms: ["양자", "양자 컴퓨터", "양자 컴퓨팅", "quantum", "quantum computing"],
  },
  "로봇": {
    theme: "tech",
    seoulQuery: "로봇",
    terms: ["로봇", "로봇 산업", "robotics", "robot"],
  },
};

const ORGANIZATIONS = [
  {
    aliases: ["NASA", "나사"],
    name: "NASA",
    url: "https://www.nasa.gov/feed/",
    proof: "https://www.nasa.gov/feed/",
    domestic: false,
  },
  {
    aliases: ["MIT", "MIT AI", "MIT Engineering"],
    name: "MIT",
    url: "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml",
    proof: "https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml",
    domestic: false,
  },
  {
    aliases: ["ESA", "유럽우주국"],
    name: "ESA",
    url: "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss",
    proof: "https://bsky.app/profile/did:plc:yqfmy2p54vqgekrcz5zzykhl/rss",
    domestic: false,
  },
  {
    aliases: ["Ai2", "Allen Institute"],
    name: "Ai2",
    url: "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss",
    proof: "https://bsky.app/profile/did:plc:i4kytxgsu3yfsrt2ml3o7tgq/rss",
    domestic: false,
  },
  {
    aliases: ["USGS", "미국지질조사소"],
    name: "USGS",
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom",
    proof: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.atom",
    domestic: false,
  },
  {
    aliases: ["KAIST", "한국과학기술원"],
    name: "KAIST",
    url: "https://ee.kaist.ac.kr/research-achieve/feed/",
    proof: "https://ee.kaist.ac.kr/research-achieve/feed/",
    domestic: true,
  },
  {
    aliases: ["과학기술정보통신부", "과기정통부", "MSIT"],
    name: "과학기술정보통신부",
    url: "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94",
    proof: "https://www.msit.go.kr/user/rss/rss.do?bbsSeqNo=94",
    domestic: true,
  },
  {
    aliases: ["행정안전부", "MOIS"],
    name: "행정안전부",
    url: "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012",
    proof: "https://www.mois.go.kr/gpms/view/jsp/rss/rss.jsp?ctxCd=1012",
    domestic: true,
  },
  {
    aliases: ["MFDS", "식약처", "식품의약품안전처"],
    name: "식품의약품안전처",
    url: "https://www.mfds.go.kr/www/rss/brd.do?brdId=ntc0021",
    proof: "https://www.mfds.go.kr/www/rss/list.do",
    domestic: true,
  },
  {
    aliases: ["EMA", "유럽의약품청"],
    name: "유럽의약품청(EMA)",
    url: "https://www.ema.europa.eu/en/new-human-medicine-new.xml",
    proof: "https://www.ema.europa.eu/en/new-human-medicine-new.xml",
    domestic: false,
  },
  {
    aliases: ["MCEE"],
    name: "기후·에너지·환경 공식 피드",
    url: "https://www.mcee.go.kr/home/web/board/rss.do?menuId=10598&boardMasterId=939",
    proof: "https://www.mcee.go.kr/home/web/board/rss.do?menuId=10598&boardMasterId=939",
    domestic: true,
  },
  {
    aliases: ["LG에너지솔루션"],
    name: "LG에너지솔루션",
    url: "https://news.lgensol.com/feed/",
    proof: "https://news.lgensol.com/feed/",
    domestic: true,
  },
  {
    aliases: ["삼성전자", "Samsung"],
    name: "삼성전자",
    url: "https://news.samsung.com/kr/feed",
    proof: "https://news.samsung.com/kr/feed",
    domestic: true,
  },
  {
    aliases: ["연방준비제도", "Federal Reserve"],
    name: "미국 연방준비제도",
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
    proof: "https://www.federalreserve.gov/feeds/press_all.xml",
    domestic: false,
  },
];

const URL_RE = /(?:^|\s)(?:https?:\/\/|www\.)[^\s]+/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const API_KEY_RE = /^(?:sk|pk|ghp|gho|github_pat|AKIA|AIza)[_-][A-Za-z0-9_-]{16,}$/;
const RANDOM_TOKEN_RE = /^(?:[A-Za-z0-9_-]{32,}|[A-Fa-f0-9]{32,})$/;
const BEARER_RE = /^bearer\s+[A-Za-z0-9_-]{20,}$/i;
const RRN_RE = /\b\d{6}-?\d{7}\b/;
const MOBILE_RE = /\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/;
const ACCOUNT_RE = /\b\d{2,6}-\d{2,6}-\d{4,6}\b/;
const LABELED_ID_RE = /(?:여권|주민등록|주민번호|계좌번호|카드번호)\s*(?:번호)?\s*[:：]?\s*[A-Za-z0-9-]{6,}/i;

export function officialCandidates(keyword) {
  const value = String(keyword ?? "").trim();
  if (!value || isRejectedQuery(value)) return [];

  const organization = findOrganization(value);
  if (organization) return [officialHomeCandidate(organization)];

  const resolvedProfile = findProfile(value);
  const profile = resolvedProfile?.profile || null;
  const plan = profile
    ? { theme: profile.theme, categories: [THEME_SEOUL[profile.theme] || "economy"] }
    : fallbackPlan(value);
  const terms = profileTerms(profile, value);
  const generalNews = /(?:최신\s*)?(?:소식|뉴스|동향|정보|news)$/i.test(value);
  const seoulKeyword = resolvedProfile?.exact || (profile && generalNews) ? (profile.seoulQuery || value) : value;
  const entries = plan.categories.map((category) => ({
    url: seoulSearchUrl(category, seoulKeyword),
    name: `서울시 ${SEOUL_CATEGORIES[category]} 분야`,
    proof: `${SEOUL_HOME}/${category}/`,
    domestic: true,
    rank: 1,
    terms,
  }));

  if (plan.theme) {
    for (const id of DEDICATED[plan.theme] || []) {
      const source = SOURCES[id];
      entries.push({
        ...source,
        url: typeof source.url === "function" ? source.url(value) : source.url,
        rank: 0,
        terms,
      });
    }
    for (const feed of BASE_FEEDS) {
      if (!feed.themes.includes(plan.theme)) continue;
      entries.push({
        url: feed.url,
        name: feed.name,
        proof: feed.url,
        domestic: feed.domestic,
        rank: 2,
        terms,
      });
    }
  }

  entries.sort((left, right) => {
    const domesticDiff = Number(right.domestic) - Number(left.domestic);
    if (domesticDiff !== 0) return domesticDiff;
    return left.rank - right.rank;
  });

  const candidates = [];
  const seenUrls = new Set();
  for (const entry of entries) {
    addCandidate(candidates, seenUrls, entry);
    if (candidates.length >= MAX_CANDIDATES) break;
  }
  return candidates;
}

export function officialHomeCandidates(keyword) {
  const value = String(keyword ?? "").trim();
  if (!value || value.includes("@") || isRejectedQuery(value)) return [];
  const organization = findOrganization(value);
  return organization ? [officialHomeCandidate(organization)] : [];
}

export function directTerms(keyword) {
  if (!keyword) return [];
  const result = findProfile(keyword);
  if (result && (result.exact || /(?:최신\s*)?(?:소식|뉴스|동향|news)$/i.test(keyword))) {
    return profileTerms(result.profile, keyword);
  }
  return [keyword];
}

export function matchesTopic(keyword, terms, item) {
  const text = `${item?.title ?? ""}\n${item?.description ?? item?.text ?? ""}`;
  if (!text.trim()) return false;
  if (isOfficialHomeTerms(terms)) return true;
  const normalized = text.toLowerCase().replace(/\s+/g, " ");
  const compact = normalized.replace(/ /g, "");
  const values = [...(Array.isArray(terms) ? terms : []), keyword];
  for (const value of values) {
    if (termMatches(normalized, compact, value)) return true;
  }
  return false;
}

function addCandidate(candidates, seenUrls, entry) {
  const url = String(entry?.url ?? "").trim();
  if (!url || seenUrls.has(url)) return;
  if (!/^https:\/\/[^\s]+$/.test(url)) return;
  const proof = /^https:\/\//.test(String(entry?.proof ?? ""))
    ? String(entry.proof).trim()
    : url;
  if (!/^https:\/\/[^\s]+$/.test(proof)) return;
  const terms = uniqueTerms(entry?.terms || []).slice(0, MAX_TERMS);
  if (!terms.length) return;
  seenUrls.add(url);
  candidates.push({
    url,
    name: String(entry?.name ?? "").trim().slice(0, 160),
    proof,
    domestic: entry?.domestic === true,
    terms,
  });
}

function officialHomeCandidate(organization) {
  return {
    url: organization.url,
    name: organization.name,
    proof: organization.proof,
    domestic: organization.domestic,
    terms: [OFFICIAL_HOME],
  };
}

function isOfficialHomeTerms(terms) {
  return Array.isArray(terms) && terms.length === 1 && terms[0] === OFFICIAL_HOME;
}

function findProfile(keyword) {
  const normalized = normalizeText(keyword);
  const compact = compactText(keyword);
  let best = null;
  for (const [alias, profile] of Object.entries(PROFILES)) {
    const aliasNormalized = normalizeText(alias);
    const aliasCompact = compactText(alias);
    const matched = /[\u0080-\uFFFF]/.test(aliasCompact)
      ? compact.includes(aliasCompact)
      : new RegExp(`(^|[^a-z0-9])${escapeRegExp(aliasCompact)}($|[^a-z0-9])`, "i").test(normalized)
        || new RegExp(`(^|[^a-z0-9])${escapeRegExp(aliasCompact)}($|[^a-z0-9])`, "i").test(compact);
    if (!matched) continue;
    const exact = aliasNormalized === normalized || aliasCompact === compact;
    if (!best || aliasCompact.length > best.aliasLength
      || (aliasCompact.length === best.aliasLength && exact && !best.exact)) {
      best = { profile, aliasLength: aliasCompact.length, exact };
    }
  }
  return best ? { profile: best.profile, exact: best.exact } : null;
}

function findOrganization(keyword) {
  const normalized = normalizeText(keyword);
  const compact = compactText(keyword);
  for (const organization of ORGANIZATIONS) {
    for (const alias of organization.aliases) {
      const aliasNormalized = normalizeText(alias);
      const aliasCompact = compactText(alias);
      if (aliasNormalized === normalized || aliasCompact === compact) return organization;
    }
  }
  return null;
}

function profileTerms(profile, keyword) {
  return uniqueTerms([keyword, ...(profile?.terms || [])]).slice(0, MAX_TERMS);
}

function fallbackPlan(value) {
  const normalized = normalizeText(value);
  const compact = compactText(value);
  const categories = new Set(["economy"]);
  let theme = null;

  if (includesAny(compact, normalized, ["지진", "지진계", "단층", "쓰나미", "지진해일", "여진"])) {
    categories.clear();
    categories.add("safe");
    theme = "earthquake";
  } else if (includesAny(compact, normalized, ["산불", "재난", "화재", "홍수", "태풍", "폭우", "산사태"])) {
    categories.clear();
    categories.add("safe");
    theme = "disaster";
  } else if (includesAny(compact, normalized, [
    "교통", "지하철", "버스", "도로", "교통카드", "모빌리티",
    "자율주행", "전기차", "기후동행카드", "수소차", "택시", "항공",
  ])) {
    categories.clear();
    categories.add("traffic");
    if (includesAny(compact, normalized, ["수소"])) categories.add("env");
    if (includesAny(compact, normalized, ["자율주행", "전기차"])) theme = "transport";
  } else if (includesAny(compact, normalized, [
    "환경", "미세먼지", "대기", "수질", "폐기물", "기후", "탄소",
    "에너지", "재생", "수소", "원자력", "원전",
  ])) {
    categories.clear();
    categories.add("env");
    if (includesAny(compact, normalized, ["수소", "원자력", "원전"])) categories.add("economy");
    if (includesAny(compact, normalized, ["기후", "탄소", "에너지", "수소", "원자력", "원전"])) {
      theme = "climate";
    }
  } else if (includesAny(compact, normalized, [
    "바이오", "신약", "제약", "백신", "의료", "헬스", "유전체",
  ])) {
    theme = "bio";
  } else if (includesAny(compact, normalized, [
    "복지", "돌봄", "아동", "노인", "장애인", "취약계층",
  ])) {
    categories.clear();
    categories.add("welfare");
    theme = "welfare";
  } else if (includesAny(compact, normalized, [
    "문화", "공연", "전시", "예술", "영화", "음악", "관광", "축제",
    "스포츠", "야경", "한강",
  ])) {
    categories.clear();
    categories.add("culture");
    theme = "culture";
  } else if (includesAny(compact, normalized, [
    "반도체", "배터리", "로봇", "양자", "AI", "인공지능", "기술", "산업",
    "우주", "위성", "발사", "연구", "개발", "과학", "5G", "6G",
  ])) {
    theme = "tech";
  } else if (includesAny(compact, normalized, [
    "금리", "물가", "환율", "주식", "부동산", "경제", "금융", "예산", "세제",
    "국채", "채권",
  ])) {
    theme = "interest";
  }

  return { theme, categories: [...categories] };
}

function includesAny(compact, normalized, needles) {
  return needles.some((needle) => {
    const wanted = compactText(needle);
    if (!wanted) return false;
    if (/[\u0080-\uFFFF]/.test(wanted)) return compact.includes(wanted);
    const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(wanted)}($|[^a-z0-9])`, "i");
    return pattern.test(normalized) || pattern.test(compact);
  });
}

function seoulSearchUrl(category, keyword) {
  return `${SEOUL_HOME}/${category}/?feed=rss2&s=${encodeURIComponent(keyword)}`;
}

export function isRejectedQuery(value) {
  if (value.includes("@")) return true;
  if (URL_RE.test(value)) return true;
  if (EMAIL_RE.test(value)) return true;
  if (JWT_RE.test(value)) return true;
  if (API_KEY_RE.test(value)) return true;
  if (BEARER_RE.test(value)) return true;
  if (RANDOM_TOKEN_RE.test(value)) return true;
  if (RRN_RE.test(value)) return true;
  if (MOBILE_RE.test(value)) return true;
  if (ACCOUNT_RE.test(value)) return true;
  if (LABELED_ID_RE.test(value)) return true;
  return false;
}

function normalizeText(value) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function compactText(value) {
  return normalizeText(value).replace(/\s+/g, "");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termMatches(haystack, compact, term) {
  const wanted = String(term ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  if (!wanted) return false;
  if (/[^\x00-\x7f]/.test(wanted)) return compact.includes(wanted.replace(/ /g, ""));
  if (!haystack.includes(wanted)) return false;
  return new RegExp('(^|[^a-z0-9])' + escapeRegExp(wanted) + '($|[^a-z0-9])', 'i').test(haystack);
}

function uniqueTerms(values) {
  const seen = new Set();
  const result = [];
  for (const value of values) {
    const text = String(value ?? "").trim().replace(/\s+/g, " ");
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}
