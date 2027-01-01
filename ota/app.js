/* 주식 차트 분석 - 프론트엔드 (단일 페이지, 외부 CDN 없음)
 * 데이터: 네이버 금융 공개 API (Java 브리지 NativeBridge.fetch 로 호출)
 *  - 실시간 시세: polling.finance.naver.com/api/realtime/domestic/stock/{codes}
 *  - 일/주/월/분봉: api.finance.naver.com/siseJson.naver
 *  - 종목 검색: ac.stock.naver.com/ac?q=...&target=stock
 *  - 상승률 상위(오늘 급등주): m.stock.naver.com/api/stocks/up/{KOSPI|KOSDAQ}
 */
(function () {
  'use strict';

  /* ============================================================
   * 1. 기본 데이터 / 상수
   * ============================================================ */
  var APP_VERSION = '2.2.1';     // 웹 번들 버전 — APK 에서는 매니페스트 versionName 보다 높으면 이 번들 버전(OTA)을 우선 표시
  var APP_VERSION_CODE = 59;     // v2.2.1: APK 버전 코드 — APK 에서는 NativeBridge.getAppVersionInfo()(매니페스트 versionCode)을 우선 사용
  /* ⚡ v2.1.4: OTA 웹 번들 자동 업데이트 — 이 APK·웹 번들의 OTA 코드(2.2.1 → 5900).
   *  - version.json 의 otaCode > 현재 otaCode 이고 otaMinVersionCode <= APP_VERSION_CODE 이면
   *    NativeBridge(AndroidOtaBridge.checkOtaNow) 가 index.html · style.css · app.js 를 내려받아 SHA-256 검증 후 web_ota/ 로 교체한다.
   *  - 교체 완료 시 window.__onOtaReady(otaVersion) → 상단 배너 `⚡ 새 버전(vX.Y.Z) 준비 완료! [지금 적용]` → webView.reload() */
  var APP_OTA_CODE = 5900;
  var OTA_REQUIRED_FILES = ['index.html', 'style.css', 'app.js'];
  var OTA_APPLY_BTN_TEXT = '지금 적용';
  /* 🔄 v1.7.3: GitHub 원터치 인앱 업데이트
   *  - version.json: https://raw.githubusercontent.com/tutle001-cell/gaemigul-releases/main/version.json
   *  - 폴백: GitHub Releases latest API (version.json 이 없거나 실패하면 릴리즈 정보로 확인)
   *  - 새 버전이면 #updateModal(새 버전 vX.Y.Z가 나왔어요!) → [지금 업데이트] → NativeBridge.downloadAndInstallApk(apkUrl) */
  var UPDATE_CHECK_URL = 'https://raw.githubusercontent.com/tutle001-cell/gaemigul-releases/main/version.json';
  /* 🗓️ v2.0.1: 공모주 일정 데이터 (매일 오전 8:00 자동 동기화 · 확정 공시/증권신고서 기준) */
  var IPO_SCHEDULE_URL = 'https://raw.githubusercontent.com/tutle001-cell/gaemigul-releases/main/ipo.json';
  var IPO_SCHEDULE_CACHE_KEY = 'stockchart.ipo_schedule.v1';
  var IPO_SCHEDULE_TTL_MS = 5 * 60 * 1000;
  var IPO_SCHEDULE_TIMEOUT_MS = 12000;
  var UPDATE_LATEST_API_URL = 'https://api.github.com/repos/tutle001-cell/gaemigul-releases/releases/latest';
  var UPDATE_FALLBACK_APK_URL = 'https://github.com/tutle001-cell/gaemigul-releases/releases/latest/download/stock-chart-app.apk';
  var UPDATE_AUTO_DELAY_MS = 1500;   // 스플래시 종료 후 약 1.5초 뒤 자동 확인
  var CHART_SETTINGS_KEY = 'stockchart.chartsettings.v1';   // ⚙️ v1.6.8: 차트 설정 저장 키 (JSON)
  var THEME_KEY = 'stockchart.theme.v1';   // 색 테마 저장 키('dark' | 'light', 없으면 기본 다크)
  var colorTheme = 'dark';       // 'dark' | 'light'
  var BGM_KEY = 'stockchart.bgm.v1';   // 🎵 배경음악 ON/OFF 저장 키 ('on' | 'off', 없으면 기본 ON)
  var bgmEnabled = true;         // true(기본 ON) | false(OFF)
  /* 🎶 v2.0.7: 6곡 BGM 릴레이 — 선택한 곡 index(0~5 · 기본 0) · 🔁 6곡 자동 릴레이(기본 ON) · 곡 선택 모달 상태 */
  var BGM_TRACK_KEY = 'stockchart.bgm_track.v1';
  var BGM_RELAY_KEY = 'stockchart.bgm_relay.v1';
  var BGM_TRACKS = [
    { index: 0, name: '차분한 로파이 기본', genre: '로파이', cls: 'g-lofi', asset: 'bgm_ant.mp3' },
    { index: 1, name: '재즈 피아노 1 · 카페 브러시', genre: '재즈', cls: 'g-jazz', asset: 'bgm_2.mp3' },
    { index: 2, name: '재즈 피아노 2 · 레이트 나이트', genre: '재즈', cls: 'g-jazz', asset: 'bgm_3.mp3' },
    { index: 3, name: '로파이 2 · 빗소리 포커스', genre: '로파이', cls: 'g-lofi', asset: 'bgm_4.mp3' },
    { index: 4, name: '시티팝 1 · 모닝 그루브', genre: '시티팝', cls: 'g-city', asset: 'bgm_5.mp3' },
    { index: 5, name: '신스팝 2 · 프레시 포커스', genre: '신스팝', cls: 'g-synth', asset: 'bgm_6.mp3' }
  ];
  var bgmTrackIndex = 0;         // 현재 BGM 곡 index (0~5)
  var bgmRelay = true;           // true = 6곡 자동 릴레이(기본) | false = 현재 곡 반복
  var bgmPickerOpen = false;     // 🎶 배경음악 곡 선택 모달(#bgmPickerModal) 열림 여부
  var VOICE_GENDER_KEY = 'stockchart.voicegender.v1';   // 🔔 알림 목소리 성별 저장 키 ('female' | 'male')
  var voiceGender = 'female';    // 'female'(👩 여자 · 민지, 기본) | 'male'(👨 남자)
  var ALERT_VOLUME_KEY = 'stockchart.alert_volume.v1';   // 🔊 v1.6.3: 알림음 볼륨 % 저장 키 (0~100 · 기본 100)
  var alertVolume = 100;         // 알림음(체결·충전·초기화 목소리 · 도우미 TTS) 볼륨 %
  var BGM_VOLUME_KEY = 'stockchart.bgm_volume.v1';       // 🎵 v1.6.3: 배경음악 볼륨 % 저장 키 (0~100 · 기본 30)
  var bgmVolume = 30;            // 배경음악 볼륨 %
  var STORAGE_KEY = 'stockchart.watchlist.v1';
  var US_STORAGE_KEY = 'stockchart.uswatchlist.v1';
  var MARKET_KEY = 'stockchart.market.v1';
  var CODE_RE = /^[0-9A-Z]{6}$/;
  var US_CODE_RE = /^[A-Z0-9.]{1,12}$/;
  var currentMarket = 'KR';      // 'KR' | 'US'
  var stateEpoch = 0;            // 국가 전환 시 이전 요청 응답을 무시하기 위한 토큰
  var watchlists = { KR: null, US: null };

  /* v1.6.6: 첫 실행(저장된 카테고리가 아직 없을 때)에는 관심 종목 카테고리를 비워 둔다.
   * 예전 버전의 시드 카테고리(로봇·2차전지·반도체·양자컴퓨터·디스플레이)는 제거했다.
   * 처음 설치한 사용자는 ＋ 새 카테고리 / 종목 검색으로 직접 원하는 카테고리와 종목을 추가한다. */
  var INITIAL_CATEGORIES = [];

  /* 미국 주식 관심 종목 — v1.6.6 부터 첫 실행 시드 카테고리 없음(빈 상태로 시작) */
  var US_INITIAL_CATEGORIES = [];

  var TF_CONFIG = {
    // v1.6.8: 이동평균 5·20·60·120 (차트 설정 → 상단지표 → 이동평균)
    // v1.9.0: 분봉 4종(1분·5분·15분·60분) — intraday/barMin 로 X축·카운트다운·자동 갱신을 공통 처리
    day:    { label: '일봉', visible: 60,  spanDays: 450,  line: false, ma: [5, 20, 60, 120] },
    week:   { label: '주봉', visible: 52,  spanDays: 1300, line: false, ma: [5, 20, 60, 120] },
    month:  { label: '월봉', visible: 36,  spanDays: 3300, line: false, ma: [5, 20, 60, 120] },
    // 📈 v2.2.0: 분봉 4종 기본 표시를 캔들차트로 (선 그래프는 헤더 `#chartStyleBtn` 으로 전환 · stockchart.minutestyle.v1)
    minute: { label: '1분',  visible: 120, spanDays: 7,    line: false, ma: [], intraday: true, barMin: 1,  refreshMs: 3000 },
    min5:   { label: '5분',  visible: 120, spanDays: 5,    line: false, ma: [], intraday: true, barMin: 5,  refreshMs: 15000 },
    min15:  { label: '15분', visible: 120, spanDays: 30,   line: false, ma: [], intraday: true, barMin: 15, refreshMs: 30000 },
    min60:  { label: '60분', visible: 120, spanDays: 90,   line: false, ma: [], intraday: true, barMin: 60, refreshMs: 60000 }
  };

  // v1.9.0: 분봉(1분·5분·15분·60분) 타임프레임인지
  function isIntradayTf(tf) { return !!(tf && TF_CONFIG[tf] && TF_CONFIG[tf].intraday); }
  function isMinuteTf(tf) { return isIntradayTf(tf); }

  /* 📈 v2.2.0: 분봉 차트 표시 방식 — 기본 캔들차트, 헤더 버튼(`#chartStyleBtn`)으로 선 그래프 ↔ 캔들차트 전환
   *  - 선택은 localStorage(stockchart.minutestyle.v1: 'candle' | 'line')에 저장해 종목을 바꾸거나 앱을 다시 열어도 유지 */
  var MINUTE_STYLE_KEY = 'stockchart.minutestyle.v1';
  var minuteStyle = null;   // null = 저장값 아직 안 읽음 | 'candle'(기본) | 'line'
  var MINUTE_STYLE_LABELS = { candle: '📈 캔들', line: '📉 선' };
  function normalizeMinuteStyle(v) { return v === 'line' ? 'line' : 'candle'; }
  function loadMinuteStyle() {
    var saved = null;
    try { saved = storage.get(MINUTE_STYLE_KEY); } catch (e) { saved = null; }
    minuteStyle = normalizeMinuteStyle(saved);
    return minuteStyle;
  }
  function getMinuteStyle() {
    if (minuteStyle == null) loadMinuteStyle();
    return minuteStyle;
  }
  function isMinuteLineMode() { return getMinuteStyle() === 'line'; }
  /* 일봉·주봉·월봉은 cfg.line(항상 false=캔들), 분봉은 저장된 표시 방식(기본 캔들 / 선) */
  function minuteChartIsLine(tf) {
    if (isIntradayTf(tf)) return isMinuteLineMode();
    return !!(tf && TF_CONFIG[tf] && TF_CONFIG[tf].line);
  }
  function updateChartStyleBtn() {
    var b = document.getElementById('chartStyleBtn');
    if (!b) return false;
    var show = isIntradayTf(currentTf);
    b.classList.toggle('hidden', !show);
    if (show) {
      var isLine = isMinuteLineMode();
      b.textContent = isLine ? MINUTE_STYLE_LABELS.line : MINUTE_STYLE_LABELS.candle;
      b.classList.toggle('line-on', isLine);
      b.setAttribute('aria-label', (isLine ? '선 그래프' : '캔들차트') + ' 표시 중 — 누르면 ' + (isLine ? '캔들차트' : '선 그래프') + '로 전환');
      b.setAttribute('title', '분봉 ' + (isLine ? '선 그래프' : '캔들차트') + ' → 누르면 ' + (isLine ? '캔들' : '선') + ' 전환');
    }
    return show;
  }
  function setMinuteStyle(v) {
    minuteStyle = normalizeMinuteStyle(v);
    try { storage.set(MINUTE_STYLE_KEY, minuteStyle); } catch (e) {}
    if (chartState && isIntradayTf(chartState.tf)) {
      chartState.line = isMinuteLineMode();
      drawChart();
      updateChartInfo(null);
    }
    updateChartStyleBtn();
    return minuteStyle;
  }
  function toggleMinuteStyle() { return setMinuteStyle(isMinuteLineMode() ? 'candle' : 'line'); }

  /* ⚙️ v1.6.8: 차트 설정 항목 21개 (상단지표 6 · 하단지표 8 · 설정 7)
   *  - 각 항목 key 는 localStorage(stockchart.chartsettings.v1) JSON 의 키와 1:1 로 맞는다.
   *  - def: true 가 기본값(초기화 시 복원되는 값). */
  var CHART_SETTING_DEFS = {
    top: [
      { key: 'ma',            label: '이동평균',        desc: '주가 평균값을 보여주는 가장 대중적인 지표', def: true },
      { key: 'ichimoku',      label: '일목균형표',      desc: '4개의 기준선으로 추세 흐름을 보여주는 지표', def: false },
      { key: 'bb',            label: '볼린저밴드',      desc: '상한선과 하한선의 폭을 보여주는 지표', def: false },
      { key: 'volumeProfile', label: '매물대분석',      desc: '가격대별 거래량을 비교하는 막대모양 지표', def: false },
      { key: 'envelope',      label: '엔벨로프',        desc: '주가의 이동평균값을 기준으로 움직이는 지표', def: false },
      { key: 'psar',          label: '파라볼릭 SAR',    desc: '추세전환시점을 알려주는 지표', def: false }
    ],
    bottom: [
      { key: 'volume',   label: '거래량',               desc: '주식 거래량을 보여주는 막대모양 지표', def: true },
      { key: 'rsi',      label: 'RSI',                  desc: '매수/매도의 강도를 나타내는 지표', def: false },
      { key: 'macd',     label: 'MACD',                 desc: '단기/장기 이동평균선의 차이를 보여주는 지표', def: false },
      { key: 'obv',      label: 'OBV',                  desc: '가격변화에 대한 거래량을 파악하는 지표', def: false },
      { key: 'stoch',    label: '스토캐스틱 오실레이터', desc: '최고가와 최저가 사이의 범위 안에서 현재 가격의 위치를 %로 나타내는 지표', def: false },
      { key: 'cci',      label: 'CCI',                  desc: '최근 가격이 평균가격의 이동 평균과 얼마나 떨어져 있는가를 나타내는 지표', def: false },
      { key: 'dmi',      label: 'DMI',                  desc: '현재의 시장추세와 강도를 함께 나타내는 지표', def: false },
      { key: 'williamsR', label: '윌리엄스 R',          desc: '일정기간 동안의 최고가와 최저가 대비 현재 종가의 위치를 측정하는 지표', def: false }
    ],
    general: [
      { key: 'myAvg',           label: '내 평단가선',      def: true },
      { key: 'tradeMarkers',    label: '구매/판매 표시',    def: false },
      { key: 'volumeMA',        label: '거래량 이동평균선', def: false },
      { key: 'highLow',         label: '최고가/최저가',     def: false },
      { key: 'logScale',        label: '로그 스케일',       def: false },
      { key: 'candleCountdown', label: '봉 카운트다운',     def: false },
      { key: 'bottomControls',  label: '차트하단 컨트롤바', def: false }
    ]
  };

  var QUOTE_INTERVAL_MS = 3000;        // v1.6.8: 관심종목 시세·지수 자동 갱신 3초
  var DETAIL_REFRESH_INTERVAL_MS = 3000; // v1.6.8: 상세 화면 현재가·호가·분봉 자동 갱신 3초
  var DAILY_TTL_MS = 300000;
  var MINUTE_TTL_MS = 3000;            // v1.6.8: 분봉 3초마다 갱신
  var GAINERS_TTL_MS = 15000;          // v1.6.8: 급등주·급락주 15초마다 갱신

  /* ============================================================
   * 2. 상태
   * ============================================================ */
  var watchlist = null;
  var newCatOpen = false;
  var quotes = {};
  var indices = {};
  var lastQuoteAt = 0;
  var quoteError = null;
  var quotePromise = null;

  var dailyCache = {};   // code -> { candles, fetchedAt, analysis }
  var dailyError = {};
  var chartCache = {};   // code:tf -> { candles, fetchedAt }
  var dailyQueueRunning = false;

  var activeTab = 'watch';
  var paperSubTab = 'watch'; // 모의투자 화면 안에서 보여 줄 세그먼트 탭(관심/급등주/검색)
  var drawerOpen = false;
  var paperDetailOpen = false; // 📊 모의투자 손익 상세보기 모달(#paperDetailModal) 열림 상태
  /* 🔄 v1.7.3: 인앱 업데이트 상태 */
  var updateInfo = null;                    // 최신 릴리즈 정보 { versionCode, versionName, apkUrl, notes }
  var updateModalOpen = false;              // #updateModal 열림 상태
  var updateDownloading = false;            // APK 다운로드 진행 중 여부
  var updateCheckPromise = null;            // 진행 중인 확인 요청
  var updateAutoCheckScheduled = false;     // 자동 확인 예약 여부 (1회만)
  var updateState = { status: 'idle', error: null, progress: 0, available: false, checkedAt: 0, dismissedVersion: null, remote: null, local: null };
  /* ⚡ v2.1.0: OTA 웹 번들 자동 업데이트 상태 */
  var otaState = { ready: false, version: '', otaCode: 0, checking: false, dismissed: false, available: false, remoteOtaCode: 0, remoteVersion: '' };
  var lastVersionJsonCandidate = null;      // fetchUpdateCandidate 의 version.json 후보 (otaCode · otaFiles 포함)

  var currentCode = null;
  var detailFallback = { name: '', market: '' };
  /* 📰 v2.0.0: 종목별 최신 관련 뉴스 피드 (#secNews) */
  var detailNewsSeq = 0;
  var detailNews = { code: '', name: '', status: '', items: [], error: '' };
  var currentTf = 'day';
  var detailChooserOpen = false;
  var chartState = null;
  var chartSeq = 0;
  /* ⚙️ v1.6.8: 차트 설정 상태 (모달의 임시 상태 pending → 확인 시 저장·적용) */
  var chartSettings = null;
  var chartSettingsPending = null;
  var chartSettingsTab = 'top';
  var chartSettingsInfoHidden = {};
  var chartCountdownTimer = null;
  var detailRefreshBusy = false;

  var searchTimer = null;
  var searchSeq = 0;
  var searchItems = [];
  var searchThemes = [];
  var searchQuery = '';
  var searchAdding = null;
  var searchError = null;

  var themeCatalog = { list: [], fetchedAt: 0, promise: null };
  var THEME_TTL_MS = 600000;
  var currentTheme = null;
  var themeSeq = 0;
  var themeReturnTab = 'search';   // v1.6.6: 테마 상세를 닫을 때 돌아갈 탭 ('search' | 'watch')

  /* v1.6.6: 주목받는 테마 (관심 종목 탭 · 한국 주식 전용)
   *  - 상승: 등락률 내림차순 TOP 5 (sortType=changeRate&sortDirection=desc)
   *  - 하락: 등락률 오름차순 TOP 5 (sortType=changeRate&sortDirection=asc)
   *  - 거래량: 거래량 내림차순 TOP 5 (sortType=tradingVolume&sortDirection=desc)
   *  네이버 증권 테마 랭킹 v2 API(stock.naver.com)가 changeRate · totalTradingVolume · totalTradingValue 를 제공한다. */
  var HOT_THEME_ENDPOINT = 'https://stock.naver.com/api/stockSecurity/rankings/v2/domestic/themes';
  var HOT_THEME_SIZE = 5;
  var HOT_THEME_TTL_MS = 60000;
  var HOT_THEME_SORTS = {
    up:     { label: '상승',   sortType: 'changeRate',    sortDirection: 'desc' },
    down:   { label: '하락',   sortType: 'changeRate',    sortDirection: 'asc'  },
    volume: { label: '거래량', sortType: 'tradingVolume', sortDirection: 'desc' }
  };
  var hotTheme = { sort: 'up', status: 'idle', error: null, items: [], fetchedAt: 0, cache: {}, promises: {} };

  /* v1.6.6: 미국 주식 '주목받는 테마' — 네이버에 공개 미국 테마 API가 없어 대표 미국 테마 14개를 직접 정의하고
   * 기존 미국 실시간 시세(fetchQuotesRaw(worldstock/stock))로 테마별 평균 등락률·합산 거래량을 계산한다. */
  var US_HOT_THEMES = [
    { id: 'us_ai', name: 'AI·챗봇', codes: ['MSFT.O', 'GOOGL.O', 'META.O', 'PLTR.O', 'NVDA.O', 'ORCL.K', 'CRM', 'PATH.K'] },
    { id: 'us_semi', name: '반도체·GPU', codes: ['NVDA.O', 'AMD.O', 'AVGO.O', 'TSM', 'MU.O', 'ASML.O', 'INTC.O', 'QCOM.O'] },
    { id: 'us_bigtech', name: '빅테크·클라우드', codes: ['AAPL.O', 'MSFT.O', 'GOOGL.O', 'AMZN.O', 'META.O', 'ORCL.K', 'NFLX.O', 'SNOW.K'] },
    { id: 'us_ev', name: '전기차·자율주행', codes: ['TSLA.O', 'RIVN.O', 'LCID.O', 'NIO', 'XPEV.K', 'GM.O', 'F', 'ACHR.K'] },
    { id: 'us_quantum', name: '양자컴퓨터', codes: ['IONQ.K', 'RGTI.O', 'QBTS.O', 'QUBT.O', 'ARQQ.O'] },
    { id: 'us_space', name: '우주·항공', codes: ['RKLB.O', 'ASTS.O', 'LUNR.O', 'RDW', 'SPCE.K', 'BA', 'JOBY.K'] },
    { id: 'us_robot', name: '로봇·자동화', codes: ['ISRG.O', 'SYM.O', 'ROK', 'TER.O', 'PATH.K', 'TSLA.O'] },
    { id: 'us_bio', name: '바이오·비만치료제', codes: ['LLY', 'NVO', 'PFE', 'MRK', 'AMGN.O', 'VRTX.O', 'HIMS.K', 'VKTX.O'] },
    { id: 'us_cyber', name: '사이버보안', codes: ['CRWD.O', 'PANW.O', 'ZS.O', 'FTNT.O', 'OKTA.O', 'S', 'NET'] },
    { id: 'us_fintech', name: '핀테크·코인', codes: ['COIN.O', 'MSTR.O', 'HOOD.O', 'PYPL.O', 'V', 'MA', 'SOFI.O'] },
    { id: 'us_power', name: '원전·전력인프라', codes: ['VST', 'CEG.O', 'NEE', 'SMR', 'OKLO.K', 'CCJ', 'GEV', 'NNE.O'] },
    { id: 'us_defense', name: '방위산업', codes: ['LMT', 'RTX', 'NOC', 'GD', 'LHX', 'KTOS.O'] },
    { id: 'us_energy', name: '에너지·석유', codes: ['XOM', 'CVX', 'COP', 'SLB', 'OXY'] },
    { id: 'us_consumer', name: '소비재·리테일', codes: ['AMZN.O', 'COST.O', 'WMT.O', 'TGT', 'HD', 'NKE'] }
  ];
  var usHotTheme = { status: 'idle', error: null, themes: [], fetchedAt: 0, promise: null };

  var gainers = { KOSPI: [], KOSDAQ: [], US: [], fetchedAt: 0, loading: false, error: null };
  var gainersPromise = null;
  var gainerAdding = null;
  /* v1.6.6: 📉 오늘 급락주 (v1.6.7 문구 변경) — 오늘 급등주와 같은 구조(하락률 상위) */
  var losers = { KOSPI: [], KOSDAQ: [], US: [], fetchedAt: 0, loading: false, error: null };
  var losersPromise = null;
  var loserAdding = null;
  var themeAdding = null;

  /* 📰 관심 종목 실시간 뉴스 */
  var NEWS_MAX_CODES = 12;        // 뉴스를 조회할 관심 종목 코드 최대 개수
  var NEWS_PAGE_SIZE = 4;         // 종목당 가져올 기사 수
  var NEWS_KEEP_COUNT = 15;       // 중복 제거·정렬 후 유지할 최신 기사 수
  var NEWS_COLLAPSED_COUNT = 3;   // 기본으로 보여 줄 기사 수
  var NEWS_EXPANDED_MAX = 10;     // ‘더보기’로 펼쳤을 때 최대 기사 수
  var NEWS_INTERVAL_MS = 30000;   // 자동 갱신 주기(30초 · v1.6.8 단축)
  var news = { items: [], status: 'idle', error: null, fetchedAt: 0, expanded: false };
  var newsPromise = null;
  var newsSeq = 0;

  /* 🔥 오늘의 추천종목 TOP 5 */
  var PICKS_INTERVAL_MS = 15000;   // 자동 갱신 주기(15초 · v1.6.8 단축)
  var PICKS_CANDIDATE_COUNT = 12;  // 일봉 지표를 계산할 급등주 후보 수(한국)
  var PICKS_US_LIST_SIZE = 30;     // 미국: 상승률 상위 목록 요청 크기(후보 여유분 포함)
  var PICKS_US_CANDIDATE_COUNT = 20; // 미국: 일봉 지표를 계산할 후보 수(캔들 부족 종목이 있어도 5종목을 채우도록 넉넉히)
  var PICKS_LIMIT = 5;             // 카드에 표시할 최종 추천 종목 수
  var picks = { items: [], status: 'idle', error: null, fetchedAt: 0, updated: '' };
  var picksPromise = null;
  var picksPromiseMarket = null;   // 진행 중인 picksPromise 가 어느 시장 요청인지

  /* 미국 상세 기본정보 캐시 / 외국인 투자자 동향 상태 */
  var usBasicCache = {};
  var foreignFlow = { code: null, seq: 0, status: 'idle', data: null };
  var FX_TTL_MS = 10000;   // v1.10.0: 환율 배지·원화 환산 10초 캐시 (3초 주기 갱신에 맞춤)
  var fxCache = { rate: null, at: 0, promise: null }; // USD/KRW 환율 캐시
  /* 💵 v1.10.0: 미국 주식 화면 상단 실시간 USD/KRW 환율 배지 상태
   *  네이버 환율 API(exchangeInfo: closePrice · fluctuations · fluctuationsRatio · fluctuationsType)를 파싱한다. */
  var fxQuote = { rate: null, change: null, ratio: null, dir: 'EVEN', tradedAt: '', at: 0 };
  /* 💰 v1.10.0: 종목 상세 배당 정보 캐시 — 국내 종목 (code -> { has, yieldText, dpsText, ... }) / 미국은 usBasicCache[code].dividend */
  var dividendCache = {};

  /* 💼 모의투자(가상 자금) — 관심 종목과 별도 저장 키 */
  var PAPER_KEY = 'stockchart.paper.v1';
  var PAPER_HISTORY_KEY = 'antcave_paper_history_v1'; // 📜 주식 거래내역 저장 키 (최근 200건 유지)

  /* 💸 v1.10.0 → v2.0.8: 모의투자 수수료·세금 반영은 항상 ON(기본 적용)으로 고정
   *  - v2.0.8: 왼쪽 ☰ 드로어의 `💸 모의투자 수수료·세금 반영` 행·토글(#btnDrawerPaperFee) 제거 · 저장된 OFF 값도 무시하고 항상 반영
   *  - 국내: 매수 수수료 0.015% · 매도 수수료 0.015% + 거래세 0.18% (매도 총 0.195%)
   *  - 미국: 매수·매도 각 0.25% (달러 기준 계산 → 원화 환산 반영) */
  var PAPER_FEE_KEY = 'stockchart.paper_fee.v1';
  var paperFeeEnabled = true;
  var KR_PAPER_FEE_RATE = 0.00015;
  var KR_PAPER_TAX_RATE = 0.0018;
  var US_PAPER_FEE_RATE = 0.0025;

  /* 📱 v1.10.0: 홈 화면 위젯(시안 1 · 통합형 4×2) 동기화
   *  - 지수 3종(코스피·코스닥·나스닥) · 관심종목 최대 3개 · 모의투자 요약(보유 종목/원금/현금/환율 포함)을
   *    NativeBridge.syncWidgetData(json) → SharedPreferences(gaemigul_widget_prefs) + 위젯 즉시 갱신 */
  var WIDGET_MAX_WATCH = 3;
  var WIDGET_SYNC_MIN_INTERVAL_MS = 10000;
  var widgetIndices = { KOSPI: null, KOSDAQ: null, NASDAQ: null };
  var widgetQuoteCache = {};      // code -> { price, ratio, dir }
  var widgetLastSyncAt = 0;
  var widgetSyncTimer = null;
  var widgetNasdaqAt = 0;         // 📱 v1.10.1: 국내 화면에서도 나스닥(.IXIC) 지수를 따로 받아 위젯에 채운다 (30초 캐시)
  var widgetNasdaqPromise = null;
  var WIDGET_NASDAQ_TTL_MS = 30000;
  var URL_INDEX_US_IXIC = 'https://polling.finance.naver.com/api/realtime/worldstock/index/.IXIC';
  var PAPER_HISTORY_MAX = 200;
  var PAPER_START = 0;   // v1.6.6: 첫 설치(저장된 모의투자 데이터 없음) 시 모의투자 현금·원금 0원으로 시작 (시드머니 충전)
  var SEED_MAX_CHARGE = 30000000;   // v2.0.9: 모의투자 시드머니 최대 충전금액 3천만 원 (누적 원금 기준 · 기존 1억 원에서 변경)
  var SEED_MAX_MSG = '최대 충전금액은 3천만원 입니다.';
  var paper = { cash: PAPER_START, principal: PAPER_START, holdings: [] };
  var paperHistory = [];            // 📜 주식 거래내역 (오래된 순 · 배열 끝이 최신)
  var tradeHistoryOpen = false;     // 📜 주식 거래내역 상세보기 모달(#tradeHistoryModal) 열림 상태
  var tradeHistoryMonth = null;     // 거래내역 모달에서 보고 있는 달 'YYYY-MM'
  var tradeHistoryFilter = 'all';   // 거래내역 모달 필터: 'all' | 'buy' | 'sell'
  var pendingCharge = 0;
  var resetArmed = false;
  var resetTimer = null;
  var paperQuotes = {};
  var PAPER_SUMMARY_INTERVAL_MS = 5000; // 💼 메인 모의투자 현황 카드 자동 갱신 주기(5초 · v1.6.8 단축)
  var orderbookSeq = 0;
  var manageCache = {};
  var manageSeq = 0;
  var tradePriceEdited = false;    // 모의투자 주문 단가를 사용자가 직접 수정했는지
  var tradeEditSource = 'qty';     // 마지막으로 사용자가 수정한 입력: 'qty' | 'amount'
  var marketStates = { KR: null, US: null };

  /* ⏳ v1.8.0: 예약 주문(미체결 지정가 · 자동 익절/손절) */
  var PAPER_ORDERS_KEY = 'stockchart.paper_orders.v1';   // 미체결 예약 주문 목록 저장 키 (JSON 배열)
  var pendingOrders = [];          // [{ id, side:'buy'|'sell', kind:'limit'|'takeProfit'|'stopLoss', code, name, market:'KR'|'US', price, qty, amtKrw, createdAt }]
  var orderMode = 'instant';       // 주문 방식: 'instant'(즉시 체결) | 'reserved'(예약 주문)
  var sellReserveKind = 'takeProfit';   // 예약 매도 조건: 'takeProfit'(목표가 이상 익절) | 'stopLoss'(지정가 이하 손절)

  /* 🔔 v1.8.0: 관심종목 급등락(±5%) · 목표가 알림 */
  var ALERT_SURGE_KEY = 'stockchart.alert_surge.v1';     // 급등락(±5%) 알림 ON/OFF 저장 키 ('on'|'off', 기본 ON)
  var PRICE_ALERTS_KEY = 'stockchart.price_alerts.v1';   // 종목별 상한·하한 목표가 저장 키 (JSON)
  var SURGE_ALERT_SENT_KEY = 'stockchart.alert_surge_sent.v1';   // 당일·방향별 1회 중복 방지
  var PRICE_ALERT_SENT_KEY = 'stockchart.price_alert_sent.v1';   // 당일·방향별 1회 중복 방지
  var SURGE_ALERT_THRESHOLD = 5;   // 급등락 알림 기준 |등락률| 5%
  var surgeAlertEnabled = true;    // 기본 ON
  var priceAlerts = {};            // code -> { upper: n|null, lower: n|null, market: 'KR'|'US' }
  var surgeAlertSent = { day: '', keys: {} };
  var priceAlertSent = { day: '', keys: {} };

  /* 🔔 v1.9.0: 백그라운드 시세 감시 (앱이 꺼져 있어도 JobScheduler 약 15분 주기로 목표가·±5% 급등락 확인) */
  var BG_WATCH_KEY = 'stockchart.bg_watch.v1';   // 'on'|'off' · 기본 ON
  var bgWatchEnabled = true;

  /* 📊 v1.9.0: 매매 성과 리포트 (왼쪽 ☰ 드로어 → #paperReportModal 전용 상세 화면 · #paperTab 에는 리포트 카드 없음) */
  var paperReportOpen = false;
  var paperReportPeriod = 'all';    // 'all' | 'month' | '7d'
  var paperReportMarket = 'all';    // 'all' | 'kr' | 'us'

  /* 📊 v1.10.2: 포트폴리오 비중 도넛 통합 카드 (#paperHoldings 안 · 보유 종목 + 원화 예수금) */
  var PORTFOLIO_COLORS = ['#F04452', '#F5A524', '#3182F6', '#A78BFA', '#22C55E', '#14B8A6', '#EC4899', '#EAB308', '#6366F1', '#84CC16'];
  var PORTFOLIO_CASH_COLOR = '#64748B';

  /* 📅 v1.10.2: 수익률 캘린더 (왼쪽 ☰ 드로어 `📅 수익률 캘린더` → #pnlCalendarModal 전용 모달) */
  var pnlCalendarOpen = false;
  var pnlCalendarMonth = null;      // 보고 있는 달 'YYYY-MM'
  var pnlCalendarSelected = null;   // 선택한 날짜 'YYYY-MM-DD'

  /* 💧 v1.10.2: 물타기 · 평단가 계산기 (#avgDownModal) — 종목 상세 `💧 물타기 계산` 또는 드로어 `💧 물타기 계산기` */
  var avgDownOpen = false;
  var avgDownContext = null;        // { source: 'detail' | 'drawer', code, name, market: 'KR' | 'US' }
  var avgDownMode = 'qty';          // 'qty'(수량으로 계산) | 'amount'(금액으로 계산)

  /* 🗓️ v2.0.1: 공모주 일정 (#ipoScheduleModal · 왼쪽 ☰ 드로어 `🗓️ 공모주 일정`) */
  var ipoScheduleState = { open: false, status: 'idle', loading: false, error: '', updatedAt: '', fetchedAt: 0, items: [] };
  var ipoSchedulePromise = null;

  /* 📢 v1.8.0: 업데이트 공지 모달 (#releaseNotesModal) */
  var releaseNotesOpen = false;
  var APP_RELEASE_NOTES = [
    {
      version: '2.2.1',
      title: '🎉 휴장일엔 장 알림이 울리지 않아요 — 국장·미장 휴장일 자동 제외',
      items: [
        '🎉 국내 증시(코스피·코스닥) 휴장일에는 국장 시작 10분 전 · 장 시작 · 장 마감 알림이 울리지 않아요',
        '🇺🇸 미국 증시(NYSE·NASDAQ) 휴장일에도 미장 시작 10분 전 · 장 시작 · 장 마감 알림이 울리지 않아요 (Good Friday 등 포함)',
        '📅 주말은 물론 2026~2028년 국장·미국장 휴장일(신정·설날·추석·대체공휴일·연말 휴장일·미국 공휴일)을 앱에 내장했어요',
        '➡️ 휴장일 다음 알람은 다음 실제 거래일로 자동 예약돼요 (예: 2027-01-01 신정 → 2027-01-04 월요일)',
        '🛡️ 이미 예약돼 있던 알람이 휴장일에 울리더라도 알림을 표시하지 않고 다음 거래일로 다시 예약해요',
        '⚠️ 정부가 갑자기 지정하는 임시공휴일은 다음 앱 업데이트 전까지 자동으로 빠지지 않아요',
        '🖥️ 미리보기(개미굴 버전 1)에도 휴장일 알람 자동 제외 안내를 반영했어요'
      ]
    },
    {
      version: '2.2.0',
      title: '📈 분봉도 캔들차트로 — 📈 캔들 ↔ 📉 선 전환 버튼',
      items: [
        '📈 종목 상세의 분봉 4종(1분·5분·15분·60분)이 이제 선 그래프 대신 캔들차트(몸통·꼬리, 양봉 빨강 · 음봉 파랑)로 표시돼요',
        '🔀 차트 헤더의 `📈 캔들` 버튼을 누르면 `📉 선` 그래프로, 다시 누르면 캔들차트로 바로 전환돼요 (분봉 탭에서만 보이는 버튼)',
        '🕯️ 분봉 캔들차트에서도 십자선 툴팁에 시·고·저·종가가 모두 나오고, 내 평단가선·거래 표시·하단지표·거래량이 그대로 동작해요',
        '📉 선 그래프 모드에서는 기존처럼 종가 라인 + 아래 면적 음영과 `OO 종가 라인 (최근 N봉)` 범례가 나와요',
        '💾 고른 표시 방식은 저장돼서 종목을 바꾸거나 앱을 다시 열어도 유지돼요 (기본값 캔들차트)',
        '📱 분봉 120봉이 한 화면에 들어와도 몸통이 잘 보이도록 분봉 캔들 최소 폭을 살짝 넓혔어요 (핀치 줌하면 더 넓어짐)',
        '🖥️ 미리보기(개미굴 버전 1)에도 캔들 · 선 전환 버튼을 반영했어요'
      ]
    },
    {
      version: '2.1.9',
      title: '🔗 종목명만 누르면 바로 종목 상세로 — 앱 전체 적용',
      items: [
        '🔗 예약 주문 목록 · ✏️ 예약 주문 수정 창의 종목명을 누르면 바로 그 종목의 차트·주문 상세로 이동해요',
        '📊 매매 성과 리포트의 🏆 최고 수익 · ⚠️ 최대 손실 종목, 📋 종목별 상세 성과, 🧾 최근 실현손익 체결 내역에서도 종목명을 누르면 상세로 이동해요',
        '📅 수익률 캘린더 일별 매매 내역 · 💧 물타기 계산기 · 🤖 AI 매매 가이드의 종목명도 눌러서 바로 이동할 수 있어요',
        '📰 관심 종목 뉴스의 종목명 배지를 누르면 기사 대신 그 종목 상세로 이동해요 (제목·나머지 영역은 기존처럼 기사 열기)',
        '📊 자유게시판 수익인증 카드 · 모의투자 포트폴리오 도넛 가운데 최대 비중 종목명도 누르면 종목 상세로 이동해요',
        '🎨 누를 수 있는 종목명에는 점선 밑줄이 있고 누르면 금색으로 강조돼요 (거래내역 종목 탭과 같은 느낌)',
        '📈 모의투자 손익 상세에 보유 종목별 현재가도 함께 보여요 (국내 원 · 미국 달러, 원화 환산 병기)',
        '🖥️ 미리보기(개미굴 버전 1)에도 같은 종목명 클릭 이동과 손익 상세 현재가를 반영했어요'
      ]
    },
    {
      version: '2.1.8',
      title: '🕗 시간외 상태 배지 · 모의투자 주문 단가 문구 수정',
      items: [
        '🕗 국내 시간외 단일가가 열려 있는 동안 상단 장 상태 배지와 종목 상세 상태가 `장 마감 · 시간외`로 표시돼요',
        '✅ 정규장이 끝난 뒤에는 다시 `장중`으로 잘못 표시되지 않아요 (장 마감 후에는 `장 마감` · 주말은 `휴장`)',
        '⏱ 시간외 시간대에도 즉시 모의 매수·매도는 그대로 가능해요',
        '🏷️ 모의투자 주문 화면에서 즉시 체결 모드일 때 `주문 단가` 옆 문구가 `(현재 시장가)`로 표시돼요',
        '✏️ 예약 주문 모드에서는 지금처럼 `(희망 매수·매도가)`로 표시돼요',
        '🖥️ 미리보기(개미굴 버전 1)에도 같은 시간외 상태 표시와 주문 단가 문구를 반영했어요'
      ]
    },
    {
      version: '2.1.7',
      title: '❤️ 종목 상세 하트 버튼 — 관심종목 간편 등록·해제',
      items: [
        '❤️ 종목 상세 화면 오른쪽 위 새로고침(⟳) 옆에 하트 버튼이 생겼어요',
        '🤍 빈 하트를 누르면 나의 관심 종목에 바로 추가되고 빨간 하트로 바뀌어요',
        '❤️ 이미 관심종목에 있으면 하트를 누르는 것만으로 관심종목에서 뺄 수 있어요',
        '📱 관심종목 목록 · 홈 화면 위젯 · 클라우드 저장까지 자동으로 함께 반영돼요',
        '🖥️ 미리보기(개미굴 버전 1)에도 같은 하트 버튼과 새로고침 버튼을 반영했어요',
        '📊 모의투자 손익 상세 창에서도 보유 종목의 현재 평단가를 함께 볼 수 있어요'
      ]
    },
    {
      version: '2.1.6',
      title: '⏱ 모의투자 주문 체결 가격 수정 — 현재 시장가 기준 체결',
      items: [
        '⏱ 즉시 체결은 입력 단가와 관계없이 항상 현재 시장가로만 체결돼요 (주문 단가 입력 고정)',
        '📈 예약 매수·익절·손절 주문도 조건가가 아닌 조건 충족 시점의 현재 시세로 체결돼요',
        '💰 체결 금액·수수료·수익률이 실제 현재 시세 기준으로 계산돼 수익률 펌핑이 사라져요',
        '🌙 장중 백그라운드에서 체결된 예약 주문도 현재가로 반영돼요',
        '🔒 즉시 체결 모드에서는 주문 단가 칸이 현재가로 고정(읽기 전용)으로 표시돼요',
        '✏️ 예약 주문에서는 지금처럼 지정가·목표가를 직접 입력할 수 있어요',
        '🖥️ 미리보기(개미굴 버전 1)에도 같은 체결 가격 수정을 반영했어요'
      ]
    },
    {
      version: '2.1.5',
      title: '💬 실시간 채팅 · 📷 사진 전송 · 🔔 안 읽은 메시지 배지',
      items: [
        '💬 왼쪽 ☰ 메뉴 `💬 실시간 채팅`이 추가돼 개미들과 실시간으로 이야기할 수 있어요',
        '📷 채팅방에서 사진도 보낼 수 있어요 (800px 자동 압축 · 누르면 크게 보기) · 🔔 안 읽은 채팅은 숫자 배지(99+)로 보여요',
        '⏱ 채팅방을 열면 2초마다 새 메시지를 자동으로 불러오고, 내 메시지·관리자 계정은 삭제할 수 있어요',
        '📌 실시간 채팅은 자유게시판·공지사항과 완전히 분리돼 있어요',
        '📜 주식 거래내역에서 종목을 누르면 바로 차트·주문 상세로 이동해요',
        '✏️ 예약 주문 수량·주문금액 수정 기능 추가 (단가/목표가·수량 수정, 현금·보유 수량 한도 검증)',
        '⚡ 오늘의 추천종목 TOP 5 거래대금·변동폭 주도주 표시 추가 (태그 뱃지 + 거래대금·변동폭 스탯 박스)'
      ]
    },
    {
      version: '2.1.4',
      title: '🛡️ 운영 보호 계정 추가',
      items: [
        '🛡️ 운영 보호 계정 추가 (v2.1.4)',
        '새로 추가된 보호 계정도 앱을 새로 설치하지 않고 자동으로 인식해요'
      ]
    },
    {
      version: '2.1.3',
      title: '📌 공지사항 메뉴 분리 · 🔔 새 공지 알림 배지',
      items: [
        '📌 왼쪽 ☰ 메뉴 맨 위에 `📌 공지사항` 전용 메뉴가 추가돼 필독 공지·운영 안내만 모아 볼 수 있어요',
        '💬 자유게시판에서는 공지글을 빼고 일반 글만 보여요 (공지 탭·공지 말머리 없음)',
        '🔔 새 공지가 올라오면 `📌 공지사항` 옆에 안 읽은 공지 개수 배지가 떠요 — 공지사항을 한 번 열어 보면 사라져요',
        '👑 공지 작성·수정·삭제는 관리자 계정 전용, 일반 계정은 읽기만 할 수 있어요'
      ]
    },
    {
      version: '2.1.2',
      title: '⚡ OTA 버전 표시 수정 · 📌 공지글 관리자 \'✏️ 수정\' 반영',
      items: [
        '⚡ OTA 버전 표시 수정 · 📌 공지글 관리자 \'✏️ 수정\' 반영'
      ]
    },
    {
      version: '2.1.1',
      title: '⚡ APK 재설치 없는 OTA 자동 업데이트 첫 테스트 완료!',
      items: [
        '⚡ APK 재설치 없는 OTA 자동 업데이트 첫 테스트 완료!',
        '🔄 상단 버전 표기가 v2.1.1로 바로 반영돼요',
        '📌 공지글 관리자 전용 \'✏️ 수정\' 기능 추가'
      ]
    },
    {
      version: '2.1.0',
      title: '⚡ 앱 재설치 없이 자동 업데이트 (OTA)',
      items: [
        '⚡ 새 버전이 나오면 앱을 다시 설치하지 않아도 화면·기능이 자동으로 업데이트돼요',
        '🔄 앱을 켜면 새 버전을 자동 확인하고, 준비되면 상단 `⚡ 새 버전(vX.Y.Z) 준비 완료!` 배너가 떠요',
        '📥 [지금 적용]을 누르면 바로 새 화면으로 바뀌고, 누르지 않아도 다음에 앱을 열 때 자동으로 적용돼요',
        '☰ 메뉴 `앱 업데이트 확인`을 누르면 새 버전이 있을 때 바로 받아 적용할 수 있어요',
        '💾 관심종목·모의투자 기록·설정·배경음악은 그대로 유지돼요'
      ]
    },
    {
      version: '2.0.10',
      title: '🏆 고난도 업적 조건 상향 · 📢 업데이트 공지 버전 표시',
      items: [
        '🏆 고난도 업적 조건 상향 — 👑 전설의 개미 2억 원 · 🔥 무패의 승부사 20연속 익절',
        '📢 업데이트 공지 부제가 항상 현재 버전을 표시하도록 수정'
      ]
    },
    {
      version: '2.0.9',
      title: '📷 자유게시판 사진 첨부 · 📌 공지글 좋아요/댓글 제한',
      items: [
        '📷 자유게시판 글쓰기에 사진 첨부 기능 추가 (1장)',
        '📌 공지글은 좋아요·댓글이 제한되며 관리자만 삭제할 수 있어요',
        '🏆 고난도 업적 4종 추가 (총 34종 · 부자/재벌 개미 조건 조정)',
        '🎖️ 내 개미 정보에서 딴 업적을 대표 칭호로 장착할 수 있어요',
        '💰 모의지갑 최대 충전 한도를 3천만 원으로 변경',
        '⚔️ 왼쪽 메뉴에 \'주간 모의투자 리그\' 추가 (매주 월요일 리셋)',
        '🔒 모의지갑 초기화 시 \'초기화\' 입력 확인 안전장치 추가',
        '🖼 사진은 최대 800px로 자동 압축되고, 눌러서 크게 볼 수 있어요',
      ]
    },
    {
      version: '2.0.8',
      title: '🎵 상단 BGM 알약 구분선 제거 · 여백 정리',
      items: [
        '🎵 상단 BGM 알약 정리 — 상단바 배경음악 알약(`🎶 2/6` · `ON`) 가운데에 있던 세로 구분선을 없앴어요. 이제 번호와 ON/OFF 사이가 깔끔한 여백으로만 나뉘어 `2/6` 숫자가 잘리거나 `ON`과 겹치지 않아요.',
        '↔️ 알약이 좁은 화면에서 줄어들거나 잘리지 않게 폭 제한을 풀고(`width: auto`) 양쪽 버튼에 여유 있는 패딩과 `6px` 간격을 두었어요.',
        '🎶 미리보기(개미굴 미리보기)에도 같은 구분선 제거·여백 수정을 반영했어요.',
        '💸 모의투자 수수료·세금 항상 적용 — 모의투자 수수료·세금이 이제 항상 반영돼요(국내 매수 0.015% · 매도 수수료 0.015% + 거래세 0.18% / 미국 매수·매도 각 0.25%). 왼쪽 ☰ 메뉴에서 `💸 모의투자 수수료·세금 반영` 행과 ON/OFF 토글을 없앴고, 주문·모의투자 화면의 수수료·세금 안내는 그대로 보여요.',
        '🏦 업적 배지 변경 — `백억 자산가` 배지를 `주식 마스터`로 바꾸고, 달성 조건을 `총 자산 10억 원 돌파`(총자산 1,000,000,000원 이상)로 올렸어요.',
        '⏸ 휴장·장 마감 시 즉시 매수·매도 제한 — 해당 시장(국장·미장)이 장 마감(CLOSE)·주말·휴장이면 즉시 매수/매도를 누를 수 없어요. `현재 휴장(장 마감) 상태라 즉시 체결할 수 없어요. 예약 주문을 이용해 주세요!` 안내가 나오고, 예약 주문은 그대로 등록돼요. 대기 중인 예약 주문도 장중(OPEN)일 때만 조건에 닿으면 체결돼요.',
        '🎉 백그라운드 예약 주문 자동 체결 + 푸시 알림 — 앱이 꺼져 있어도 약 15분마다 시세를 확인해 장중(OPEN)일 때만 예약 주문 조건(매수 지정가 이하 · 매도 익절 목표가 이상 · 손절가 이하)을 검사하고, 조건을 만족하면 `🎉 예약 주문 체결 알림`을 보내요. 앱을 다시 열면 백그라운드에서 체결된 주문이 모의투자 잔고·보유종목·거래내역·수익률 캘린더·클라우드에 자동으로 반영돼요(중복 반영 방지).',
        '🏆 수익률 랭킹 마이너스 수익률 제외 — 모의투자 수익률이 마이너스(−)인 회원은 `🏆 수익률 랭킹` 목록에서 빠졌어요. 원금이 있고 수익률 0% 이상인 회원만 TOP 10 랭킹에 보여요.',
        '🔄 모의투자 초기화 경고 문구·빨간 버튼 — 초기화 확인 문구를 `현재 매수한 종목이 전체 초기화 되고 투자금액이 0원으로 초기화 되며, 수익률 랭킹 기록도 함께 사라집니다. 그래도 하시겠습니까?` 로 바꾸고, 모의투자 지갑의 `초기화` 버튼을 빨간색 위험 버튼 스타일로 강조했어요.'
      ]
    },
    {
      version: '2.0.7',
      title: '🎶 6곡 BGM 릴레이 · 상단 통합 알약 [ 🎶 1/6 | ON ] · 곡 선택 모달',
      items: [
        '🎶 6곡 BGM 릴레이 — 배경음악이 1곡 반복에서 총 6곡으로 늘어났어요. 차분한 로파이 기본 · 재즈 피아노 1 · 카페 브러시 · 재즈 피아노 2 · 레이트 나이트 · 로파이 2 · 빗소리 포커스 · 시티팝 1 · 모닝 그루브 · 신스팝 2 · 프레시 포커스가 순서대로 이어져요. 기본은 `🔁 6곡 자동 릴레이 ON` 이라 한 곡이 끝나면 다음 곡이 자동으로 재생되고, 끄면 현재 곡만 반복돼요.',
        '💊 상단 통합 알약 [ 🎶 1/6 | ON ] — 상단바 제목 옆 배경음악 버튼이 왼쪽 `🎶 1/6`(현재 곡 번호)과 오른쪽 `ON/OFF`가 `|`로 나뉜 알약 하나로 합쳐졌어요. 왼쪽 `🎶`를 누르면 곡 선택 창이 열리고, 오른쪽 `ON/OFF`를 누르면 배경음악을 바로 켜고 꺼요. 좁은 폰에서도 한 줄로 깔끔하게 보여요.',
        '🎵 BGM 곡 선택 모달 (`🎶 배경음악 (6곡)`) — 6곡 목록에 장르 태그(`로파이` · `재즈` · `시티팝` · `신스팝`)가 붙고, 현재 재생 중인 곡은 금색 테두리와 `▶ 재생 중`으로 강조돼요. 곡을 누르면 바로 그 곡으로 바뀌어 재생되고(BGM이 꺼져 있었으면 자동으로 켜져요), `🔁 6곡 자동 릴레이` 스위치(기본 ON)와 `⏭ 다음 곡` 버튼이 있어요. 닫기는 ✕ · 배경 탭 · 뒤로가기 모두 돼요.',
        '💾 선택한 곡과 릴레이 설정은 저장돼서 앱을 껐다 켜도 그대로 유지돼요. 체결·충전·초기화 목소리와 도우미 TTS가 나올 때 배경음 볼륨을 줄였다가 복원하는 덕킹, 전체 음소거, 배경음악 볼륨 설정도 6곡 모두에서 그대로 동작해요.',
        '🎶 미리보기(개미굴 미리보기)에도 같은 상단 통합 알약과 6곡 BGM 곡 선택 모달을 반영했어요.',
        '☰ 드로어 배지 정리 — 왼쪽 ☰ 메뉴 `💬 자유게시판` 제목 옆 닉네임 배지를 없앴어요. `🐜 내 개미 정보` 제목 옆 등급 배지는 닉네임을 정해 두면 `닉네임 · Lv.N`(예: `Admin · Lv.1`), 닉네임이 없으면 `Lv.N` 만 보여 주고, 아래 요약 줄은 `일개미 · 업적 N/30 달성` 으로 깔끔하게 유지돼요.'
      ]
    },
    {
      version: '2.0.6',
      title: '🏆 수익률 랭킹 · 📌 관리자 공지 상단 고정 · 🐜 다른 개미 프로필 구경 · 📊 수익인증 카드 · 👑 관리자 대시보드 분리',
      items: [
        '🏆 수익률 랭킹 — 왼쪽 ☰ 메뉴 커뮤니티 영역(`💬 자유게시판` 바로 아래 · 다크모드 위 구분선 안)에 `🏆 수익률 랭킹` 버튼이 생겼어요. 전체 회원의 모의투자 기록에서 정지(벤)되지 않고 원금이 있는 개미들의 수익률 `(총자산 − 원금) ÷ 원금 × 100` 상위 TOP 10을 `🥇🥈🥉`·4~10위 순위, 닉네임(없으면 `익명개미`), `Lv.N` 등급 배지, 수익률(수익 빨강 `+12.4%` / 손실 파랑 `-3.2%`)로 보여 줘요. 내 계정은 금색 테두리와 `나` 배지로 강조되고, 행을 누르면 그 개미의 프로필이 열려요.',
        '📌 관리자 공지 상단 고정 — 관리자 계정(admin3240)으로 로그인했을 때만 글쓰기 말머리에 `📌 공지`가 추가돼요(일반 계정은 `자유 · 국장 · 미장 · 수익인증`만). `공지`로 쓴 글은 `전체` 탭을 포함한 모든 목록에서 금색 테두리와 `📌 공지` 배지로 항상 최상단에 고정되고, 그 아래에 일반 글이 최신순으로 보여요. 말머리 탭에도 `전체 · 📌 공지 · 자유 · 국장 · 미장 · 수익인증`이 들어가요.',
        '🐜 다른 개미 프로필 구경 — 자유게시판 글·댓글 작성자 닉네임 또는 수익률 랭킹 행을 누르면 `🐜 개미 프로필` 팝업이 열려 닉네임 · `Lv.N 등급명`(예: `Lv.3 병정개미`) · `👑 관리자` 배지, 모의투자 수익률(%)과 매도 거래 수(원금이 없으면 `모의투자 시작 전`), 달성한 업적 배지 칩(`업적 N / 30 달성`)을 보여 줘요. 관심종목·계정 정보는 보여 주지 않아요.',
        '📊 수익인증 카드 — 자유게시판에서 말머리 `수익인증`을 고르면 글쓰기 화면에 `📊 내 수익 종목 첨부 (선택)` 영역이 나타나요. 내 모의투자 보유 종목(종목명 · 수익률% · 평가손익)과 최근 매도 실현손익(종목명 · 수익률% · 실현손익) 중 하나를 고르면 미리보기 카드가 붙고(다시 누르면 해제), 등록하면 목록 카드와 글 상세에 토스증권처럼 종목명 · `보유`/`실현` 배지 · 빨강/파랑 수익률% · 손익 금액이 찍힌 수익인증 미니 카드로 보여요.',
        '👑 관리자 대시보드 분리 — `🐜 내 개미 정보` 안에 있던 관리자 대시보드(현재 접속 중인 회원 · 전체 회원 목록 · 벤/해제 · 임시 비번 초기화)를 전용 `👑 관리자` 버튼으로 옮겼어요. 왼쪽 ☰ 드로어 맨 아래 `도우미` 버튼 오른쪽 옆에 있고, admin3240 관리자 계정으로 로그인했을 때만 보여요. 누르면 `#adminDashboardModal`이 열려 기존 기능을 그대로 쓸 수 있고(↻ 새로고침 · 닫기 · 뒤로가기), `내 개미 정보`에는 `👑 관리자` 배지와 `ID: admin3240`만 깔끔하게 남아요.',
        '🎟️ 회원가입 초대 코드 — 관리자 대시보드 맨 위 `🎟️ 회원가입 초대 코드` 카드에서 초대 코드를 입력하고 `저장`을 누르면(또는 `🎲 랜덤 생성`으로 6자리 대문자·숫자 코드를 만들어 저장, `해제`로 제한 끄기) 회원가입 화면에 `초대 코드` 입력 칸이 필수로 동작해요. 관리자가 코드를 설정하지 않으면(`미설정 · 누구나 가입 가능`) 비워 두고도 가입할 수 있고, 설정했다면 올바른 코드를 입력해야 가입돼요(틀리면 `올바른 초대 코드를 입력해 주세요.` 안내).',
        '🎨 금색 버튼 글자색 수정 — 다크 모드에서 `+ 글쓰기` · 활성 말머리 칩 · 등록 버튼 등 금색 배경 버튼·배지의 글자가 밝은 색으로 보여 흐리던 문제를 고쳤어요. 금색 배경 위 글자를 진한 네이비(#0B111E)로 명시해 다크·라이트 모드 모두 또렷하게 보여요.'
      ]
    },
    {
      version: '2.0.5',
      title: '🔐 로그인 · 회원가입 · 계정별 클라우드 저장 · 👑 관리자 대시보드',
      items: [
        '🔐 로그인 · 회원가입 — 오프닝 스플래시 다음에 `로그인` 화면이 열려요. 아이디·비밀번호·`자동 로그인 유지` 체크박스(기본 ON) → `로그인`, 아래 `회원가입하기` 버튼을 누르면 별도의 `회원가입` 화면(아이디 영문·숫자 4~16자 · 비밀번호 6자 이상 · 비밀번호 확인 · 초기 닉네임 2~12자)이 열려요. `admin`·`gm`·`운영자`·`관리자`·`어드민`·`staff`·`system` 등 사칭 금지어와 비속어가 아이디·닉네임에 들어가면 가입이 막히고, 이미 쓰는 아이디는 중복 안내가 나와요.',
        '☁️ 계정별 클라우드 저장 — 로그인하면 내 계정의 관심종목 카테고리(국장·미장) · 모의투자(예수금·보유 종목) · 거래내역 · 예약 주문 · 닉네임이 그대로 복원돼요. 다른 계정으로 로그인하면 이전 계정 데이터는 남지 않고 그 계정 데이터만 불려 와요. 관심종목·모의투자 매수/매도/충전/초기화·닉네임을 바꾸면 약 1.5초 뒤 자동으로 클라우드에 저장되고, 앱이 열려 있는 동안 60초마다 최근 활동 시간이 갱신돼요.',
        '🚫 정지된 계정 차단 — 관리자가 `벤` 처리한 계정은 로그인할 때와 앱 사용 중 동기화 때 `이용이 정지된 계정입니다. 관리자에게 문의하세요.` 안내와 함께 자동으로 로그아웃돼요.',
        '🐜 내 개미 정보 — 일반 계정에는 관리자 메뉴가 전혀 보이지 않고, 아래에 `계정 정보(ID)` · `지금 클라우드 저장` · `로그아웃` 버튼만 있어요. 관리자 계정(admin3240)으로 로그인하면 맨 위에 `👑 관리자` 골드 배지와 `ID: admin3240`, `자유게시판 글·댓글 즉시 삭제 권한 활성화됨` 안내가 붙고, 관리자 대시보드에서 `🟢 현재 접속 중인 회원`(최근 2분 이내) · `👥 전체 회원 목록`을 보고 회원마다 `🚫 벤`/`✅ 해제`와 `🔑 임시 비번 초기화`(6자리 임시 비밀번호를 화면에 1회 표시)를 할 수 있어요.',
        '🗑 관리자 즉시 삭제 — 관리자 계정으로 로그인하면 자유게시판의 어떤 글·댓글이든 `🗑 삭제`를 눌렀을 때 비밀번호를 묻지 않고 확인 대화상자만 거쳐 바로 삭제돼요. 관리자 계정은 `Admin` 등 사칭 금지어가 들어간 닉네임도 관리자 비밀번호 입력 없이 저장할 수 있어요.'
      ]
    },
    {
      version: '2.0.4',
      title: '🐜 내 개미 닉네임 · 💬 자유게시판 (커뮤니티) · 사칭·비속어 필터',
      items: [
        '🐜 내 개미 닉네임 — 왼쪽 ☰ 메뉴 `🐜 내 개미 정보` 모달 맨 위에 `내 개미 닉네임` 입력·저장 칸이 추가됐어요(2~12자 · 공백 트림 · `|` 문자 불가). 저장한 닉네임은 드로어 요약과 💬 자유게시판 글·댓글 작성자에 현재 내 등급(`Lv.N`)과 함께 자동으로 표시돼요.',
        '💬 자유게시판 — 왼쪽 ☰ 메뉴의 `💬 자유게시판`을 누르면 개미굴 유저 소통 공간이 열려요. 말머리 탭 `전체` · `자유` · `국장` · `미장` · `수익인증`, 목록 카드(말머리 배지 · 제목 · 본문 미리보기 · 닉네임 + Lv.N 배지 · 좋아요 · 댓글 수 · 시간), 글쓰기/댓글 작성은 내 개미 닉네임이 자동 적용돼요(닉네임이 없으면 `내 개미 정보에서 닉네임을 먼저 정해 주세요!` 안내와 `🐜 닉네임 정하러 가기` 버튼).',
        '👍 좋아요 · 🗑 삭제 — 상세 화면에서 `👍 좋아요`(1기기 1회), 댓글 목록·작성, 글·댓글 삭제가 돼요. 글·댓글을 쓸 때 정한 숫자 4자리 삭제 비밀번호는 SHA-256 해시로만 저장하며, 삭제할 때 비밀번호 해시가 일치하면 지워져요. 빈 목록 안내, 네트워크 실패 시 `↻ 다시 시도`, 닫기·배경 탭·뒤로가기(`__androidBack`)를 지원해요.',
        '🛡️ 사칭·비속어 필터 — 닉네임에 `운영자`·`관리자`·`GM`·`admin`·`staff`·`공식` 등 사칭 우려 단어(공백·특수문자 우회 포함)가 있으면 `운영자·관리자·GM 등 사칭 우려가 있는 단어는 닉네임에 사용할 수 없어요.`라고 안내하고 저장을 막아요. 관리자라면 `내 개미 정보`의 `관리자라면 관리자 비밀번호 입력 (선택)` 칸에 관리자 비밀번호를 넣어 인증한 경우에만 저장할 수 있어요. 비속어·욕설(초성·우회 포함)은 관리자 여부와 무관하게 닉네임·글 제목·본문·댓글에서 막고 `부적절한 표현(비속어)이 포함되어 있어 등록할 수 없어요.`라고 안내해요. 관리자 인증 후에는 게시판 글·댓글을 비밀번호 없이 바로 삭제할 수 있고 `👑 관리자` 표시가 붙어요.'
      ]
    },
    {
      version: '2.0.3',
      title: '🧹 상단 시장 배지 카드 제거 — 지수 카드 위 여백 정리',
      items: [
        '🧹 상단 시장 배지 카드 제거 — 한국 주식·미국 주식 화면의 지수 카드 바로 위에 있던 작은 시장 배지 카드(`🇰🇷 한국 주식/KOR` · `🇺🇸 미국 주식/USA`)를 없앴어요.',
        '🇺🇸 미국 주식 화면의 실시간 원/달러 환율 배지(`💵 1달러 = …`)는 그대로 유지되고, 🇰🇷 한국 주식 화면에서는 빈 여백 없이 지수 카드가 바로 위로 올라와요. 시장 전환은 왼쪽 ☰ 메뉴의 `국장` · `미장`에서 해요.'
      ]
    },
    {
      version: '2.0.2',
      title: '🔥 추천종목 상단 가로선 제거 · 🤖 공모주 AI 평가 · 라이트/다크 여백 통일',
      items: [
        '🔥 오늘의 추천종목 TOP 5 상단 가로선 제거 — `🔥 오늘의 추천종목 TOP 5` 제목 바로 아래(1번 종목 위)에 있던 얇은 가로 구분선을 없앴어요. 이제 제목과 종목 목록은 여백으로만 깔끔하게 나뉘어 보여요(다크·라이트 모드 모두).',
        '🤖 공모주 AI 평가 — 공모주 일정의 각 공모주 카드(`오늘 청약 · 상장` · `예정 공모주`)에 `🤖 AI 평가` 버튼을 추가했어요. Gemini API 키를 등록한 뒤 누르면 공개된 공모 조건·수요예측 정보만으로 종합 의견 배지(`수급 양호 · 청약 고려` / `보통 · 신중 검토` / `수요예측 발표 전`)와 핵심 포인트 2~3줄을 카드 아래에 보여 줘요. 예상 상장가·목표 수익률 예측은 하지 않는 참고용 분석이에요.',
        '🔑 API 키 미등록 안내 — Gemini API 키를 등록하지 않았으면 `Gemini API 키를 등록해야 AI 공모주 평가를 사용할 수 있어요` 안내와 `🔑 API 키 설정하러 가기` 버튼을 보여 주고, 누르면 AI 도우미의 API 키 입력 칸으로 바로 이동해요.',
        '🎨 라이트 모드·다크 모드 여백·정렬 통일 — `🔥 오늘의 추천종목 TOP 5` 카드(`.picks-card` · `.picks-head` · `.picks-list` · `.pick-row`)의 라이트 모드 전용 패딩·라운드·간격 오버라이드를 없애 다크 모드와 픽셀 위치·간격·테두리 두께가 100% 같아졌어요. 색상(배경·테두리 색)만 다르게 유지했어요.',
        '※ 공개된 공모 조건·수요예측 정보 기반 AI 참고용 분석이며, 청약 여부와 투자 판단의 책임은 본인에게 있습니다. (공모주 일정 모달 하단 및 AI 평가 결과에 표시)',
        '☰ 드로어 시장 전환 버튼 문구 — 왼쪽 ☰ 메뉴 맨 위 시장 전환 버튼의 큰 글씨를 `국장` · `미장`으로 바꾸고, 작은 글씨도 `한국 주식/KRW` · `미국 주식/USD`로 정리했어요.',
        '💸 모의투자 수수료·세금 반영 안내 전광판 — 드로어의 수수료·세금 반영 부제목에서 `국내 0.015%+거래세 0.18% · 미국 0.25%` 안내가 잘리지 않고 전광판처럼 부드럽게 흘러 끝까지 보여요(제목과 왼쪽 라인을 맞춰 표시).'
      ]
    },
    {
      version: '2.0.1',
      title: '🗓️ 공모주 일정 · 매일 오전 8:00 자동 업데이트',
      items: [
        '🗓️ 공모주 일정 — 왼쪽 ☰ 메뉴의 `📅 수익률 캘린더` 바로 아래 `🗓️ 공모주 일정` 버튼을 누르면 최신 공모주 청약·상장 일정을 보여 줘요. 오늘 청약(`청약 중` 빨강 배지) 또는 오늘 상장(`오늘 상장` 파랑 배지) 종목이 있으면 버튼 옆에 작게 `오늘 N건` 배지가 표시돼요.',
        '📌 오늘 청약 · 상장 — 오늘 청약 중이거나 오늘 상장하는 종목의 종목명, 확정 공모가, 청약일, 상장일, 주관 증권사 전부, 기관 경쟁률·의무보유 확약을 카드로 보여 줘요. 오늘 종목이 없으면 `오늘 청약·상장 종목이 없어요`라고 안내해요.',
        '📅 예정 공모주 — 다음 청약 일정 순으로 종목명, 확정/희망 공모가, 청약일(상장 예정일이 확인되면 함께), 주관 증권사, 기관 경쟁률을 보여 줘요.',
        '🔄 매일 오전 8:00 GitHub 릴리즈(`ipo.json`)에 업데이트되는 확정 공시·증권신고서 기준 정보만 표시하고, 모달 상단에 마지막 업데이트 시각과 `새로고침` 버튼이 있어요. 일정이 없거나 네트워크 실패 시에도 깔끔한 안내 문구와 `다시 시도` 버튼을 보여 줘요.',
        '☰ 드로어 메뉴 순서 정리 — 왼쪽 ☰ 메뉴가 `내 개미 정보 → 모의투자 → 수익률 캘린더 → 매매 성과 리포트 → 공모주 일정 → 물타기 계산기` 순서로 정돈됐어요.',
        '🔥 오늘의 추천종목 TOP 5 라이트 모드 정리 — 흰 카드 안 추천 종목 행을 둥근 모서리(12px)와 일정한 간격(gap 8px · padding 12px 14px), 은은한 톤(#FAF8F4 + 1px solid #EAE4D7)으로 다듬었어요. 미국 지수 카드의 `휴장`/`장중` 배지는 한 줄로 고정되고 긴 지수 이름은 말줄임으로 표시돼요.'
      ]
    },
    {
      version: '2.0.0',
      title: '딥 네이비 × 골드 UI 리뉴얼 · AI 매매 가이드라인 · 내 개미 정보',
      items: [
        '🎨 딥 네이비 × 골드 프리미엄 UI 리뉴얼 (라이트 · 다크) — 다크 모드는 깊은 네이비 배경(#070B14/#0A101E)·네이비 카드(#111A2E)·샴페인 골드 포인트(#F5E6A3/#C8B986)·은은한 골드 보더(#4A412A/#3A3426), 라이트 모드는 아이보리·크림 배경(#F9F7F2/#EFECE4)·순백 카드·딥 네이비 포인트(#0E172A)·골드 보더(#B8933A/#D6C69C)로 전체 화면과 모든 모달·드로어를 리뉴얼했어요. 카드 제목 왼쪽에 작은 골드 세로 포인트 바(3px × 18px)를 넣고 상단에 딥 네이비 배지 안 금색 개미 로고를 배치했어요.',
        '🤖 AI 매매 가이드라인 — 종목 상세 화면 맨 위(현재가 바로 아래)의 `🤖 AI 매매 가이드라인` 버튼을 누르면 Gemini AI가 최근 60일 일봉·이동평균선(5/20/60일)·RSI(14)·MACD·거래량 추세·고점/저점·현재가를 분석해 현재 추세 요약, 3개 가격 구간(1차·2차 분할 매수 구간 / 목표 익절 구간 / 손절·리스크 관리 기준선), 핵심 체크 포인트 3가지를 보여 줘요. Gemini API 키를 등록해야 사용할 수 있고, 키가 없으면 `🔑 API 키 설정하러 가기` 버튼으로 도우미의 API 키 입력 창으로 바로 이동해요.',
        '⚡ 원터치 연결 & 자동 세팅 — 각 가격 구간의 `매수 예약` / `매도 예약` / `알림 설정` 버튼을 누르면 모의투자 예약 주문 입력창이나 목표가 알림에 해당 가격이 자동으로 세팅돼요. `🤖 가이드라인대로 모의투자 자동 세팅` 버튼을 누르면 예수금·보유 수량에 맞춰 분할 매수 예약(매수 가능 수량의 20% 또는 1주), 목표 익절 예약 매도(보유 수량의 50% 또는 1주), 예약 손절(보유 수량), 목표가 알림을 확인 창에서 수량을 조절한 뒤 한 번에 등록할 수 있어요.',
        '🐜 내 개미 정보 — 왼쪽 ☰ 메뉴에 `내 개미 정보`(Lv.N 배지)가 추가됐어요. 모의투자 기록으로 개미 등급 5단계(Lv.1 일개미 → Lv.2 정찰개미 → Lv.3 병정개미 → Lv.4 부자개미 → Lv.5 여왕개미)를 계산해 다음 등급까지 진행 바·남은 조건을 보여 주고, 업적 배지 도감 30종(첫 매수·첫 매도·거래 5~100회·누적 수익 10만~1억·총 자산·2~10연승·미국 주식·분산 투자 3~10종목·예약 주문 체결·수익 5·10일 등)의 달성 여부를 2열 그리드로 보여 줘요.'
      ]
    },
    {
      version: '1.10.2',
      title: '포트폴리오 비중 도넛 차트 · 수익률 캘린더 · 물타기 계산기',
      items: [
        '📊 포트폴리오 비중 도넛 차트 — 💼 모의투자 화면의 보유 종목 카드가 도넛 차트 통합 카드로 바뀌었어요. 맨 위 총 평가자산(보유 N종목 + 현금)과 `국내 XX% · 미국 XX% · 현금 XX%`, 가운데 SVG 도넛 차트(구멍에 최대 비중 종목명·%), 아래 통합 리스트(색상 점 · 종목명 · 비중 % · `N주 · 평단 OOO원` · 평가액 · 수익률 · ›)를 한눈에 보여 줘요. 한국·미국 구분 없이 전체 보유 종목과 원화 예수금을 합쳐 보여 주고, 미국 주식은 현재 환율로 원화 환산해요. 종목 줄을 누르면 바로 해당 종목 상세(차트·매도) 화면으로 이동하고, 보유 종목과 현금이 모두 0원이면 깔끔한 빈 상태 안내가 나와요.',
        '📅 수익률 캘린더 — 왼쪽 ☰ 메뉴의 `📅 수익률 캘린더` 버튼을 누르면 월별 손익 달력이 열려요. ◀ YYYY년 M월 ▶ 로 달을 이동하고 오른쪽에 그 달의 월간 실현손익과 월간 승률을 보여 줘요. 7열 달력(일요일 빨강 · 토요일 파랑)에서 매도 실현손익이 있는 날은 수익이면 연한 빨강 배경 + `+XX만`/`+X,XXX원`, 손실이면 연한 파랑 배경 + `-XX만`/`-X,XXX원`으로 표시돼요. 날짜를 누르면 선택 테두리가 강조되고 아래 카드에 `M월 D일 (요일) 매매 내역` · 일별 합계 · 그날의 거래 목록(종목명 · 매수/매도 · 수량 · 실현손익 · 수익률)이 표시돼요.',
        '💧 물타기 · 평단가 계산기 — 종목 상세 `🐜 모의투자 주문` 카드 헤더의 `💧 물타기 계산` 버튼(또는 왼쪽 ☰ 메뉴 `💧 물타기 계산기`)을 누르면 평단가 계산기가 열려요. 종목 상세에서 열면 그 종목의 보유 수량·내 평단가·현재가가 자동으로 채워지고, `수량으로 계산`/`금액으로 계산` 모드를 골라 추가 매수 단가·수량(또는 금액 · 빠른 버튼 +10주/+50주/+100주, 금액 모드 +100만/+500만/+1,000만 · 미국 주식은 달러 기준)을 넣으면 `예상 새 평단가`(기존 → 새 평단, 얼마·몇 % 낮아지는지), `본전까지 필요 상승률`(기존 → 새), `합산 보유 수량 / 총 투자금`을 실시간으로 계산해 줘요. `이 수량(N주)으로 바로 매수 주문하기`를 누르면 상세 화면 주문 칸의 매수 수량에 자동 입력돼요.'
      ]
    },
    {
      version: '1.10.1',
      title: '홈 화면 위젯 크기·가독성·나스닥 표시 수정',
      items: [
        '📱 홈 화면 위젯이 4×2 칸 전체를 꽉 채워요 — 아래쪽 절반이 비어 있던 빈 공간 없이 지수 3칸과 내 모의투자·관심종목 줄이 위젯 높이에 맞춰 늘어나요.',
        '🔎 위젯 글씨를 크게 키웠어요 — 헤더 15sp, 지수 수치 14sp 굵게, 내 모의투자 손익 18sp 굵게, 관심종목 종목명·현재가 12.5sp. 수익률 배지는 손익 금액 바로 아래 줄에 넉넉하게 표시돼요.',
        '📈 나스닥 지수가 `—`로 보이던 문제를 고쳤어요 — 국내 주식 화면을 보고 있어도 나스닥 지수를 함께 받아 위젯에 표시하고, 잠시 비어 있으면 저장된 값을 유지해요.'
      ]
    },
    {
      version: '1.10.0',
      title: '홈 화면 위젯 · 모의투자 수수료·세금 반영',
      items: [
        '📱 홈 화면 위젯 (시안 1 · 통합형 4×2) — 휴대폰 홈 화면에 `개미굴` 위젯을 추가하면 코스피·코스닥·나스닥 지수 3칸, 내 모의투자 총 평가손익·수익률 배지·보유 종목/물가 환산 한 줄, 관심종목 최대 3개(종목명·현재가·등락률 배지)를 한눈에 볼 수 있어요. 위젯 본문을 누르면 개미굴 앱이 열리고, 오른쪽 ↻ 버튼을 누르면 네이버 금융 시세를 바로 다시 받아 갱신해요(약 30분마다 자동 갱신).',
        '💸 모의투자 수수료·세금 반영 ON/OFF — 왼쪽 ☰ 메뉴의 `💸 모의투자 수수료·세금 반영` 스위치를 켜면 모의투자 매수·매도(즉시 체결·예약 주문 자동 체결 모두)에 수수료·세금이 반영돼요. 국내 주식은 매수 수수료 0.015%, 매도 수수료 0.015% + 거래세 0.18%(매도 총 0.195%), 미국 주식은 매수·매도 각 0.25%예요. 주문 예상 금액·주문 확인 창·거래내역·실현손익에도 수수료·세금이 표시되고, 비율/최대 버튼도 매수 수수료를 고려해 잔고를 넘지 않게 계산해요. 스위치가 꺼져 있으면 기존처럼 수수료 0원으로 거래해요.',
        '💵 미국 주식 실시간 환율 배지 — 🇺🇸 미국 주식 화면 상단 지수 바 위에 `💵 1달러 = 1,340.2원`과 전일 대비 등락폭·등락률(`▲ +1.7원 +0.13%` / `▼`)을 보여 줘요. 3초 주기 갱신에 맞춰 네이버 환율 API로 계속 업데이트되고, 🇰🇷 국내 주식 화면에서는 숨겨요.',
        '💰 종목 상세 배당 정보 — 국내·미국 종목 상세 화면에 배당수익률·주당 배당금(미국은 추가로 배당락일·배당 지급일)을 표시해요. 배당이 없는 종목은 `배당 없음`으로 깔끔하게 보여 줘요.'
      ]
    },
    {
      version: '1.9.0',
      title: '분봉 4종 · 내 평단가선 · 매매 성과 리포트 · 백그라운드 시세 감시',
      items: [
        '📈 차트 분봉 4종 — 캔들 차트에서 `1분` · `5분` · `15분` · `60분` 봉을 고를 수 있어요(한국·미국 주식 모두 지원, 미국은 일봉+분봉). X축과 십자선 툴팁에 날짜+시간(`MM/DD HH:MM`)이 표시되고, 장 마감·주말에도 최근 거래일 분봉을 보여 줘요.',
        '📌 내 평단가선 — 모의투자로 보유 중인 종목(국내·미국)의 차트 위에 내 평균 매수가(`내 평단 72,500원` · `$185.20`)를 가로 점선과 라벨 배지로 표시해요. `⚙️ 차트 설정 → 설정 → 내 평단가선`에서 켜고 끌 수 있고(기본 ON), 보유 중이 아닌 종목에는 표시되지 않아요.',
        '📊 매매 성과 리포트 — 왼쪽 ☰ 메뉴의 `📊 매매 성과 리포트`를 누르면 전용 상세 화면이 열려요. 기간(전체 · 이번 달 · 최근 7일)과 시장(전체 · 🇰🇷 국내 · 🇺🇸 미국)을 골라 누적 실현손익, 매도 기준 승률(익절·손절·본전 횟수), 평균 수익·손실, 손익비(Profit Factor), 실현손익 추이 그래프, 최고 수익·최대 손실 종목, 종목별 상세 성과, 최근 실현손익 체결 내역을 자세히 볼 수 있어요.',
        '🔔 백그라운드 시세 감시 — 앱이 꺼져 있어도 약 15분마다 관심 종목의 목표가 도달과 ±5% 급등락을 확인해 휴대폰 알림으로 알려 줘요. 왼쪽 ☰ `알림 설정`의 `백그라운드 시세 감시` 토글로 켜고 끌 수 있어요(기본 ON · 전체 음소거 중에는 발송하지 않음).'
      ]
    },
    {
      version: '1.8.0',
      title: '예약 주문 · 목표가 알림 · 업데이트 개선 · 휴장 통일',
      items: [
        '⏳ 예약 주문 — 종목 상세 모의투자 주문에서 `예약 주문`을 고르면 지정가 주문을 등록해 둘 수 있어요. 매수는 지정가 이하로 내려오면 자동 체결, 매도는 `목표가 이상 익절` 또는 `지정가 이하 손절` 조건으로 자동 체결되고, 체결되면 상단 배너와 목소리로 알려 줘요. 미체결 예약 주문은 모의투자 화면과 주문 카드 아래 목록에서 언제든 취소할 수 있어요.',
        '🔔 관심종목 급등락(±5%) · 목표가 알림 — 왼쪽 ☰ 메뉴 `알림 설정`에서 관심종목 급등락(±5%) 알림을 켜고 끌 수 있고(기본 ON, 당일·방향별 1회), 종목 상세 화면의 `목표가 알림`에서 상한·하한 목표가를 설정하면 도달 시 상단 배너와 휴대폰 알림으로 알려 줘요.',
        '🔄 앱 업데이트 즉시 감지 — GitHub `releases/latest` API와 `version.json`을 함께 확인해 더 높은 버전을 선택하고, GitHub API 요청에 `Cache-Control: no-cache`를 보내 5분 캐시 지연 없이 새 버전을 빠르게 찾아요.',
        '📅 지수 카드 주말 휴장 통일 — 코스피·코스닥과 미국 지수 카드의 상태 배지가 주말에 닫혀 있으면 `장마감` 대신 `휴장`으로 표시돼요.',
        '📢 업데이트 공지 — 왼쪽 ☰ 메뉴의 `업데이트 공지`를 누르면 최신 버전의 주요 변경사항과 최근 버전 이력을 볼 수 있어요.',
        '🎨 대기업 마크 스타일 앱 아이콘 적용 — 딥 네이비 × 골드 기하학 개미 새 런처 아이콘(adaptive icon 포함)과 오프닝 스플래시(금색 개미 아이콘만 92px 로 서서히 페이드인 · 글자 없음)로 교체했어요.'
      ]
    },
    { version: '1.7.4', title: '인앱 업데이트 테스트 릴리즈', items: ['GitHub 원터치 인앱 업데이트(v1.7.3)가 실제 폰에서 잘 동작하는지 확인하기 위한 버전'] },
    { version: '1.7.3', title: 'GitHub 원터치 인앱 업데이트', items: ['앱 시작 시 새 버전 자동 확인 → [지금 업데이트]로 APK 다운로드(진행률) → 설치 화면', '드로어 `앱 업데이트 확인` 수동 확인 · version.json + Releases latest API 폴백'] },
    { version: '1.7.2', title: '주말 휴장 · 시간외 마감 상태 표시 수정', items: ['주말에 시간외 마감이 열려 있지 않으면 상단 배지·상세 상태를 `휴장`으로 표시'] },
    { version: '1.7.1', title: '시드머니 마이너스 버튼 · 충전 예정 되돌리기', items: ['시드머니 -50만~-1,000만 감액 버튼 4종 · 충전 예정 금액 `되돌리기`'] },
    { version: '1.7.0', title: '관심 종목 하늘색 배경 · 시드머니 최대 1억 원', items: ['나의 관심 종목 하늘색 배경(라이트·다크) · 최대 충전금액 1억 원 제한 · 차트 핀치 줌·드래그 패닝'] }
  ];

  var appActive = true;
  var timersStarted = false;

  /* ============================================================
   * 3. 유틸
   * ============================================================ */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()); }
  function addDays(d, days) { var x = new Date(d.getTime()); x.setDate(x.getDate() + days); return x; }
  function fmtTime(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }

  function num(x) {
    if (x == null) return null;
    if (typeof x === 'number') return isFinite(x) ? x : null;
    var s = String(x).replace(/,/g, '').trim();
    if (!s || s === 'null' || s === 'undefined') return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function fmtNum(v) {
    if (v == null || !isFinite(v)) return '—';
    var r = Math.round(v);
    var neg = r < 0 ? '-' : '';
    return neg + String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtSigned(v) {
    if (v == null || !isFinite(v)) return '—';
    var r = Math.round(v);
    return (r > 0 ? '+' : '') + fmtNum(r);
  }
  function fmtOrDash(v) { return (v == null || !isFinite(v)) ? '—' : fmtNum(v); }
  function signedPct(r) {
    if (r == null || !isFinite(r)) return '—';
    return (r > 0 ? '+' : '') + r.toFixed(2) + '%';
  }
  function fmtVolume(v) {
    if (v == null || !isFinite(v)) return '—';
    if (isUS()) {
      if (v >= 1000000000) return (v / 1000000000).toFixed(2) + 'B';
      if (v >= 1000000) return (v / 1000000).toFixed(2) + 'M';
      if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
      return fmtNum(v) + ' shares';
    }
    if (v >= 100000000) return (v / 100000000).toFixed(2) + '억주';
    if (v >= 10000) return fmtNum(Math.round(v / 10000)) + '만주';
    return fmtNum(v) + '주';
  }
  function isUS() { return currentMarket === 'US'; }
  function fmtUsd(v) {
    if (v == null || !isFinite(v)) return '—';
    var neg = v < 0 ? '-' : '';
    var s = Math.abs(v).toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return neg + '$' + parts.join('.');
  }
  function fmtMoney(v) {
    if (v == null || !isFinite(v)) return '—';
    return isUS() ? fmtUsd(v) : fmtNum(v) + '원';
  }
  function fmtChangeMoney(v) {
    if (v == null || !isFinite(v)) return '—';
    return isUS() ? fmtUsd(Math.abs(v)) : fmtNum(Math.abs(v)) + '원';
  }
  function fmtChartVal(v) {
    if (v == null || !isFinite(v)) return '—';
    return isUS() ? fmtUsd(v) : fmtNum(v);
  }
  function fmtSignedMarket(v) {
    if (v == null || !isFinite(v)) return '—';
    if (isUS()) return (v > 0 ? '+' : v < 0 ? '-' : '') + fmtUsd(Math.abs(v));
    return fmtSigned(v);
  }
  function dirClass(q) {
    if (!q) return 'flat';
    if (q.dir === 'RISING' || q.dir === 'UPPER_LIMIT') return 'up';
    if (q.dir === 'FALLING' || q.dir === 'LOWER_LIMIT') return 'down';
    return 'flat';
  }
  function arrow(q) {
    if (!q) return '';
    if (q.dir === 'RISING' || q.dir === 'UPPER_LIMIT') return '▲';
    if (q.dir === 'FALLING' || q.dir === 'LOWER_LIMIT') return '▼';
    return '−';
  }
  function fmtYmdK(t) {
    if (!t || t.length < 8) return t || '';
    return t.slice(0, 4) + '.' + t.slice(4, 6) + '.' + t.slice(6, 8);
  }
  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtLocalTradedAt(iso) {
    if (isUS()) {
      var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(iso || ''));
      if (m) return m[2] + '.' + m[3] + ' ' + m[4] + ':' + m[5];
    }
    return fmtDateTime(iso);
  }
  function fmt2(v) {
    if (v == null || !isFinite(v)) return '—';
    var s = Math.abs(v).toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (v < 0 ? '-' : '') + parts.join('.');
  }

  /* ============================================================
   * 4. 네이티브 브리지 / 저장소
   * ============================================================ */
  var bridge = (typeof window.NativeBridge !== 'undefined' && window.NativeBridge) ? window.NativeBridge : null;
  var pendingFetches = {};
  var fetchSeq = 0;

  window.__nativeFetchResult = function (reqId, ok, body) {
    var p = pendingFetches[reqId];
    if (!p) return;
    delete pendingFetches[reqId];
    if (p.timer) clearTimeout(p.timer);
    if (ok) p.resolve(body);
    else p.reject(new Error(body || '네트워크 오류'));
  };

  function nativeFetch(url) {
    if (!bridge || typeof bridge.fetch !== 'function') {
      return fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      });
    }
    return new Promise(function (resolve, reject) {
      var id = 'q' + (++fetchSeq);
      pendingFetches[id] = {
        resolve: resolve,
        reject: reject,
        timer: setTimeout(function () {
          if (pendingFetches[id]) {
            delete pendingFetches[id];
            reject(new Error('요청 시간 초과'));
          }
        }, 20000)
      };
      try {
        bridge.fetch(id, url);
      } catch (e) {
        delete pendingFetches[id];
        reject(e);
      }
    });
  }

  var storage = {
    get: function (k) {
      try {
        if (bridge && typeof bridge.getItem === 'function') {
          var v = bridge.getItem(k);
          if (v !== null && typeof v !== 'undefined') return v;
        }
      } catch (e) {}
      try { return window.localStorage.getItem(k); } catch (e) { return null; }
    },
    set: function (k, v) {
      try { if (bridge && typeof bridge.setItem === 'function') bridge.setItem(k, v); } catch (e) {}
      try { window.localStorage.setItem(k, v); } catch (e) {}
    }
  };

  /* ============================================================
   * 5. 관심 종목 모델
   * ============================================================ */
  function createMarketState() {
    return {
      quotes: {}, indices: {}, lastQuoteAt: 0, quoteError: null,
      dailyCache: {}, dailyError: {}, chartCache: {},
      gainers: { KOSPI: [], KOSDAQ: [], US: [], fetchedAt: 0, loading: false, error: null },
      losers: { KOSPI: [], KOSDAQ: [], US: [], fetchedAt: 0, loading: false, error: null },
      picks: { items: [], status: 'idle', error: null, fetchedAt: 0, updated: '' },
      news: { items: [], status: 'idle', error: null, fetchedAt: 0, expanded: false },
      usBasicCache: {}, activeTab: 'watch'
    };
  }

  function saveCurrentMarketState() {
    if (!marketStates[currentMarket]) return;
    var s = marketStates[currentMarket];
    s.quotes = quotes; s.indices = indices; s.lastQuoteAt = lastQuoteAt; s.quoteError = quoteError;
    s.dailyCache = dailyCache; s.dailyError = dailyError; s.chartCache = chartCache;
    s.gainers = gainers; s.losers = losers; s.picks = picks; s.news = news; s.usBasicCache = usBasicCache;
    s.activeTab = activeTab;
  }

  function applyMarketState(market) {
    if (!marketStates[market]) marketStates[market] = createMarketState();
    var s = marketStates[market];
    quotes = s.quotes; indices = s.indices; lastQuoteAt = s.lastQuoteAt; quoteError = s.quoteError;
    quotePromise = null;
    dailyCache = s.dailyCache; dailyError = s.dailyError; chartCache = s.chartCache; dailyQueueRunning = false;
    gainers = s.gainers; gainersPromise = null; gainerAdding = null;
    losers = s.losers || (s.losers = { KOSPI: [], KOSDAQ: [], US: [], fetchedAt: 0, loading: false, error: null });
    losersPromise = null; loserAdding = null;
    picks = s.picks; picksPromise = null; picksPromiseMarket = null;
    news = s.news; newsPromise = null; newsSeq = 0;
    usBasicCache = s.usBasicCache || (s.usBasicCache = {});
    activeTab = s.activeTab || 'watch';
  }

  function normalizeGroups(rawGroups, market) {
    market = market || 'KR';
    var codeRe = market === 'US' ? US_CODE_RE : CODE_RE;
    var groups = [];
    var seen = {};
    (rawGroups || []).forEach(function (g) {
      if (!g || typeof g.id !== 'string' || seen[g.id]) return;
      var id = String(g.id);
      // 모든 일반 카테고리(초기 세팅 5개 포함)는 kind:'user' 로 통일. 테마는 'theme', 나의 관심 종목은 'mine'.
      var kind = (id === 'mine' || g.kind === 'mine') ? 'mine' : ((g.kind === 'theme' || id.indexOf('theme_') === 0) ? 'theme' : 'user');
      if (kind === 'user' && !String(g.name || '').trim()) g = { id: id, name: '내 카테고리', kind: kind, stocks: g.stocks };
      seen[id] = true;
      var item = {
        id: id,
        name: String(g.name || id),
        kind: kind,
        stocks: (Array.isArray(g.stocks) ? g.stocks : [])
          .filter(function (s) { return s && codeRe.test(String(s.code || '').toUpperCase()); })
          .map(function (s) { return { code: String(s.code).toUpperCase(), name: String(s.name || s.code) }; })
      };
      if (kind === 'theme') item.themeNo = g.themeNo != null ? String(g.themeNo) : id.replace('theme_', '');
      groups.push(item);
    });
    var mine = null, legacy = null;
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].id === 'mine') mine = groups[i];
      if (groups[i].id === 'custom') legacy = groups[i];
    }
    if (legacy) {
      if (!mine) { mine = { id: 'mine', name: '나의 관심 종목', kind: 'mine', stocks: [] }; groups.unshift(mine); }
      legacy.stocks.forEach(function (s) {
        if (!mine.stocks.some(function (x) { return x.code === s.code; })) mine.stocks.push(s);
      });
      groups = groups.filter(function (g) { return g.id !== 'custom'; });
    }
    if (!mine) { mine = { id: 'mine', name: '나의 관심 종목', kind: 'mine', stocks: [] }; groups.unshift(mine); }
    groups = [mine].concat(groups.filter(function (g) { return g.id !== 'mine'; }));
    return groups;
  }

  /* 첫 실행(저장된 카테고리가 없을 때)의 초기 카테고리 목록 — 이후 모든 카테고리와 똑같이 다뤄진다 */
  function initialGroups(market) {
    market = market || 'KR';
    var groups = [{ id: 'mine', name: '나의 관심 종목', kind: 'mine', stocks: [] }];
    var seeds = market === 'US' ? US_INITIAL_CATEGORIES : INITIAL_CATEGORIES;
    seeds.forEach(function (g) {
      groups.push({
        id: g.id, name: g.name, kind: 'user',
        stocks: g.stocks.map(function (s) { return { code: s.code, name: s.name }; })
      });
    });
    return groups;
  }

  function loadWatchlistFor(market) {
    market = market || 'KR';
    var key = market === 'US' ? US_STORAGE_KEY : STORAGE_KEY;
    try {
      var raw = storage.get(key);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.groups) && parsed.groups.length) {
          return { groups: normalizeGroups(parsed.groups, market) };
        }
      }
    } catch (e) {}
    return { groups: initialGroups(market) };
  }

  function loadWatchlist() {
    return loadWatchlistFor(currentMarket);
  }

  function saveWatchlist() {
    watchlists[currentMarket] = watchlist;
    storage.set(currentMarket === 'US' ? US_STORAGE_KEY : STORAGE_KEY, JSON.stringify(watchlist));
    syncBackgroundAlertsNative();
    syncWidgetDataNative(true);   // 📱 v1.10.0: 관심종목 최대 3개 → 위젯 즉시 갱신
    scheduleCloudSave();          // 🔐 v2.0.5: 관심종목 변경 → 클라우드 자동 저장(1.5초 디바운스)
  }

  function renderMarketToggle() {
    var kr = document.getElementById('btnMarketKR');
    var us = document.getElementById('btnMarketUS');
    if (kr) kr.classList.toggle('active', currentMarket === 'KR');
    if (us) us.classList.toggle('active', currentMarket === 'US');
  }

  // 상단바 제목 옆 버전 배지 — APK 에서는 매니페스트 versionName(NativeBridge.getAppVersion)을 쓰되,
  // ⚡ v2.1.1: OTA 웹 번들(APP_VERSION)이 APK 매니페스트 버전보다 높으면 번들 버전을 우선 표시한다(예: APK 2.1.0 + OTA 2.1.1 → v2.1.1).
  function currentAppVersion() {
    var v = APP_VERSION;
    try {
      if (window.NativeBridge && typeof window.NativeBridge.getAppVersion === 'function') {
        var bv = window.NativeBridge.getAppVersion();
        if (bv) {
          var s = String(bv).replace(/^v/i, '').trim();
          if (s) v = s;
        }
      }
    } catch (e) {}
    var a = parseVersionNameParts(APP_VERSION);
    var b = parseVersionNameParts(v);
    for (var i = 0; i < 3; i++) {
      if (a[i] > b[i]) return APP_VERSION;
      if (a[i] < b[i]) return v;
    }
    return v;
  }

  function renderAppVersion() {
    var el = document.getElementById('apkVerBadge');
    if (!el) return;
    var v = currentAppVersion();
    el.textContent = 'v' + v;
    el.setAttribute('title', 'APK 버전 v' + v);
  }

  function applyMarketCopy() {
    var inp = document.getElementById('searchInput');
    if (inp) {
      var ph = inp.getAttribute(isUS() ? 'data-us-placeholder' : 'data-kr-placeholder');
      if (ph) inp.setAttribute('placeholder', ph);
    }
    var help = document.getElementById('searchHelp');
    if (help) {
      help.innerHTML = isUS()
        ? '미국 종목명(한/영) · 티커(예: 애플, Apple, AAPL)로 검색됩니다. 결과에서 <b>나의 관심 종목 · 미국 카테고리</b>에 바로 담을 수 있습니다.'
        : '종목명 · 6자리 코드뿐 아니라 <b>테마/키워드</b>(예: 반도체, 로봇, 2차전지)로도 검색됩니다. 테마를 선택하면 관련주를 한 번에 담을 수 있고, 종목별 ＋ 버튼에서는 <b>나의 관심 종목 · 모든 카테고리</b>를 골라 바로 담을 수 있습니다.';
    }
    // 📰 뉴스 카드는 한국·미국 모두 표시(모의투자 화면에서만 CSS `#listView.paper-mode #newsCard` 로 숨김)
    var idxBar = document.getElementById('indexBar');
    if (idxBar) idxBar.classList.toggle('three', isUS());
    renderFxBadge();   // 💵 v1.10.0: 미국 화면에서만 USD/KRW 환율 배지 표시
  }

  function switchMarket(target) {
    target = target === 'US' ? 'US' : 'KR';
    if (target === currentMarket) return;
    saveCurrentMarketState();
    if (isDetailActive()) {
      currentCode = null; chartState = null; chartSeq++; foreignFlow.seq++;
      showView('list');
    }
    themeReturnTab = 'search';   // v1.6.6: 시장 전환 시 테마 상세는 검색 탭 기준으로 정리
    closeTheme();
    closeNewCategory();
    searchSeq++; searchTimer = null;
    searchQuery = ''; searchItems = []; searchThemes = []; searchAdding = null; searchError = null;

    currentMarket = target;
    stateEpoch++;
    // 시장 전환: 이전 시장에서 진행 중이던 추천·급등주 요청은 버리고(응답은 epoch 로 무시),
    // 새 시장 기준으로 loadPicks(true)·loadGainers(true) 가 바로 새 요청을 시작하도록 한다.
    picksPromise = null; picksPromiseMarket = null;
    gainersPromise = null; gainerAdding = null;
    losersPromise = null; loserAdding = null;
    storage.set(MARKET_KEY, currentMarket);
    watchlist = watchlists[currentMarket] || loadWatchlistFor(currentMarket);
    watchlists[currentMarket] = watchlist;
    applyMarketState(currentMarket);
    // 📰 뉴스: 전환한 시장의 관심 종목 기준으로 상태를 깔끔하게 비우고 즉시 다시 조회한다.
    news = { items: [], status: 'idle', error: null, fetchedAt: 0, expanded: false };
    newsPromise = null; newsSeq = 0;
    if (marketStates[currentMarket]) marketStates[currentMarket].news = news;

    renderMarketToggle();
    renderDrawerMarket();
    applyMarketCopy();
    var inp = document.getElementById('searchInput');
    if (inp) inp.value = '';
    document.getElementById('searchClear').classList.add('hidden');
    renderIndexBar();
    renderList();
    updateListQuotes();
    updateAllSignals();
    renderPicks();
    renderGainers();
    renderLosers();
    renderNews();
    renderSearchResults();
    updateHeaderStatus();
    setActiveTab(activeTab);
    refreshQuotes();
    refreshIndices();
    loadPicks(true);
    if (currentSegTab() === 'gainers') loadGainers(true);
    if (currentSegTab() === 'losers') loadLosers(true);
    ensureAllDaily(false);
    refreshNews(true);
    // v1.6.6: 주목받는 테마 — 한국·미국 모두 표시하고 전환 시 새로 불러온다.
    renderHotThemes();
    loadHotThemes(false);
  }

  function allCodes() {
    var out = [];
    watchlist.groups.forEach(function (g) {
      g.stocks.forEach(function (s) { if (out.indexOf(s.code) < 0) out.push(s.code); });
    });
    return out;
  }

  function findStock(code) {
    for (var gi = 0; gi < watchlist.groups.length; gi++) {
      var g = watchlist.groups[gi];
      for (var si = 0; si < g.stocks.length; si++) {
        if (g.stocks[si].code === code) return { group: g, stock: g.stocks[si] };
      }
    }
    return null;
  }

  function addStockToGroup(gid, stock) {
    var g = null;
    for (var i = 0; i < watchlist.groups.length; i++) {
      if (watchlist.groups[i].id === gid) { g = watchlist.groups[i]; break; }
    }
    if (!g) {
      g = { id: gid, name: gid === 'mine' ? '나의 관심 종목' : '직접 추가', kind: gid === 'mine' ? 'mine' : (String(gid).indexOf('theme_') === 0 ? 'theme' : 'user'), stocks: [] };
      watchlist.groups.push(g);
    }
    for (var j = 0; j < g.stocks.length; j++) {
      if (g.stocks[j].code === stock.code) return { ok: false, group: g };
    }
    g.stocks.push({ code: stock.code, name: stock.name || stock.code });
    saveWatchlist();
    return { ok: true, group: g };
  }

  function findGroup(gid) {
    for (var i = 0; i < watchlist.groups.length; i++) {
      if (watchlist.groups[i].id === gid) return watchlist.groups[i];
    }
    return null;
  }

  function groupsWithStock(code) {
    var out = [];
    watchlist.groups.forEach(function (g) {
      for (var i = 0; i < g.stocks.length; i++) {
        if (g.stocks[i].code === code) { out.push(g); return; }
      }
    });
    return out;
  }

  function groupsNotContaining(code) {
    var out = [];
    watchlist.groups.forEach(function (g) {
      for (var i = 0; i < g.stocks.length; i++) {
        if (g.stocks[i].code === code) return;
      }
      out.push({ id: g.id, name: g.name, kind: g.kind || '' });
    });
    return out;
  }

  function isThemeGroup(g) {
    return !!g && (g.kind === 'theme' || String(g.id).indexOf('theme_') === 0);
  }

  function removeStockFromGroup(gid, code) {
    var g = findGroup(gid);
    if (!g) return null;
    var before = g.stocks.length;
    g.stocks = g.stocks.filter(function (s) { return s.code !== code; });
    if (g.stocks.length === before) return null;
    saveWatchlist();
    return g;
  }

  function removeFromWatchlist(code) {
    watchlist.groups.forEach(function (g) {
      g.stocks = g.stocks.filter(function (s) { return s.code !== code; });
    });
    saveWatchlist();
  }

  function afterWatchlistChange() {
    renderList();
    updateListQuotes();
    updateAllSignals();
    refreshQuotes();
    refreshNews(true);
    if (isDetailActive() && currentCode) renderDetailAction();
    var segNow = currentSegTab();
    if (segNow === 'gainers') renderGainers();
    if (segNow === 'losers') renderLosers();
    if (segNow === 'search' && currentTheme) renderThemeView();
  }

  function groupsForChoice() {
    return watchlist.groups.map(function (g) { return { id: g.id, name: g.name, kind: g.kind || '' }; });
  }

  function membershipText(groups) {
    return groups.map(function (g) { return g.name; }).join(' · ');
  }

  /* ---------- 사용자 카테고리 만들기 ---------- */
  function setNewCategoryError(msg) {
    var el = document.getElementById('newCategoryError');
    if (el) el.textContent = msg || '';
  }

  function openNewCategory() {
    newCatOpen = true;
    document.getElementById('newCategoryBox').classList.remove('hidden');
    var btn = document.getElementById('btnNewCategory');
    if (btn) btn.classList.add('open');
    var inp = document.getElementById('newCategoryInput');
    if (inp) inp.value = '';
    setNewCategoryError('');
    try { if (inp) inp.focus(); } catch (e) {}
  }

  function closeNewCategory() {
    newCatOpen = false;
    document.getElementById('newCategoryBox').classList.add('hidden');
    var btn = document.getElementById('btnNewCategory');
    if (btn) btn.classList.remove('open');
    setNewCategoryError('');
  }

  function toggleNewCategory() {
    if (newCatOpen) closeNewCategory(); else openNewCategory();
  }

  function createUserCategory(rawName) {
    var name = String(rawName == null ? '' : rawName).replace(/\s+/g, ' ').trim();
    if (!name) { setNewCategoryError('카테고리 이름을 입력해 주세요.'); return null; }
    if (name.length > 20) { setNewCategoryError('카테고리 이름은 20자 이하로 입력해 주세요.'); return null; }
    var nn = normText(name);
    for (var i = 0; i < watchlist.groups.length; i++) {
      if (normText(watchlist.groups[i].name) === nn) {
        setNewCategoryError('같은 이름의 카테고리가 이미 있습니다.');
        return null;
      }
    }
    var base = 'cat_' + Date.now().toString(36);
    var id = base;
    var n = 1;
    while (findGroup(id)) { id = base + '_' + (++n); }
    var g = { id: id, name: name, kind: 'user', stocks: [] };
    // ‘나의 관심 종목’과 직접 만든 카테고리(cat_…) 바로 뒤, 초기 카테고리·테마보다 앞에 배치
    var pos = 0;
    for (var k = 0; k < watchlist.groups.length; k++) {
      var gid = String(watchlist.groups[k].id || '');
      if (gid === 'mine' || gid.indexOf('cat_') === 0) pos = k;
    }
    watchlist.groups.splice(pos + 1, 0, g);
    saveWatchlist();
    renderList();
    updateListQuotes();
    updateAllSignals();
    return g;
  }

  function submitNewCategory() {
    var inp = document.getElementById('newCategoryInput');
    var g = createUserCategory(inp ? inp.value : '');
    if (!g) return;
    closeNewCategory();
    toast('‘' + g.name + '’ 카테고리를 만들었습니다. 종목을 담아 보세요.');
    try {
      var sec = document.querySelector('[data-group="' + g.id + '"]');
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'center' });
    } catch (e) {}
  }

  function refreshAfterAdd(code) {
    renderList();
    updateListQuotes();
    updateAllSignals();
    refreshQuotes();
    refreshNews(true);
    ensureDaily(code, true).then(function () { onDailyUpdated(code); }, function () { dailyError[code] = true; onDailyUpdated(code); });
  }

  /* ============================================================
   * 6. API 호출 + 파서
   * ============================================================ */
  // v1.7.2: 시간외(overMarketPriceInfo) 정보가 'CLOSE'일 때는 주말·휴장일에도 직전 거래일 값이 그대로 내려오므로
  //         overMarketStatus === 'OPEN' 일 때만 시간외/프리마켓 세션으로 인정한다.
  function quoteOverInfo(d) {
    var over = d && d.overMarketPriceInfo;
    return {
      hasOver: !!over,
      overStatus: over ? String(over.overMarketStatus || '').toUpperCase() : '',
      overSession: over ? String(over.tradingSessionType || '').toUpperCase() : ''
    };
  }

  function resolveQuoteSession(d, oi) {
    var base = d.marketSessionType || '';
    var ms = String(d.marketStatus || '').toUpperCase();
    var baseAfterPre = (base === 'afterMarket' || base === 'preMarket');
    if (oi.overSession === 'AFTER_MARKET' || oi.overSession === 'PRE_MARKET') {
      if (oi.overStatus === 'OPEN') return oi.overSession === 'PRE_MARKET' ? 'preMarket' : 'afterMarket';
      return baseAfterPre ? '' : base;
    }
    if (baseAfterPre) {
      if (oi.hasOver) return oi.overStatus === 'OPEN' ? base : '';
      return ms === 'CLOSE' ? '' : base;
    }
    return base;
  }

  function parseQuote(d) {
    var dir = (d.compareToPreviousPrice && d.compareToPreviousPrice.name) ? d.compareToPreviousPrice.name : 'EVEN';
    var oi = quoteOverInfo(d);
    var price = num(d.closePriceRaw); if (price == null) price = num(d.closePrice);
    var change = num(d.compareToPreviousClosePriceRaw); if (change == null) change = num(d.compareToPreviousClosePrice);
    var ratio = num(d.fluctuationsRatioRaw); if (ratio == null) ratio = num(d.fluctuationsRatio);
    var open = num(d.openPriceRaw); if (open == null) open = num(d.openPrice);
    var high = num(d.highPriceRaw); if (high == null) high = num(d.highPrice);
    var low = num(d.lowPriceRaw); if (low == null) low = num(d.lowPrice);
    var vol = num(d.accumulatedTradingVolumeRaw); if (vol == null) vol = num(d.accumulatedTradingVolume);
    return {
      code: d.itemCode,
      name: d.stockName || '',
      price: price, change: change, ratio: ratio, dir: dir,
      open: open, high: high, low: low, volume: vol,
      valueText: d.accumulatedTradingValue || '',
      marketName: d.stockExchangeType ? (d.stockExchangeType.nameKor || d.stockExchangeType.name || '') : '',
      exchangeCode: d.stockExchangeType ? (d.stockExchangeType.code || '') : '',
      marketStatus: d.marketStatus || '',
      session: resolveQuoteSession(d, oi),
      overStatus: oi.overStatus,
      overSession: oi.overSession,
      tradedAt: d.localTradedAt || '',
      overPrice: d.overMarketPriceInfo ? num(d.overMarketPriceInfo.overPrice) : null,
      // 🕗 v2.1.8: 시간외 체결 시각 · 시장 상태 세부 구분 — 국내 시간외 단일가 판정에 쓴다
      overTradedAt: d.overMarketPriceInfo ? (d.overMarketPriceInfo.localTradedAt || '') : '',
      marketDetail: String(d.marketStatusDetailType || '').toLowerCase()
    };
  }

  function parseUsQuote(d) {
    var dir = (d.compareToPreviousPrice && d.compareToPreviousPrice.name) || 'EVEN';
    var oi = quoteOverInfo(d);
    var price = num(d.closePriceRaw); if (price == null) price = num(d.closePrice);
    var change = num(d.compareToPreviousClosePriceRaw); if (change == null) change = num(d.compareToPreviousClosePrice);
    var ratio = num(d.fluctuationsRatioRaw); if (ratio == null) ratio = num(d.fluctuationsRatio);
    var open = num(d.openPriceRaw); if (open == null) open = num(d.openPrice);
    var high = num(d.highPriceRaw); if (high == null) high = num(d.highPrice);
    var low = num(d.lowPriceRaw); if (low == null) low = num(d.lowPrice);
    var vol = num(d.accumulatedTradingVolumeRaw); if (vol == null) vol = num(d.accumulatedTradingVolume);
    return {
      code: String(d.reutersCode || d.itemCode || '').toUpperCase(),
      name: d.stockName || '',
      price: price, change: change, ratio: ratio, dir: dir,
      open: open, high: high, low: low, volume: vol,
      valueText: d.accumulatedTradingValue || '',
      marketName: d.stockExchangeType ? (d.stockExchangeType.nameKor || d.stockExchangeType.name || '') : '',
      exchangeCode: d.stockExchangeType ? (d.stockExchangeType.code || '') : '',
      marketStatus: d.marketStatus || '',
      session: resolveQuoteSession(d, oi),
      overStatus: oi.overStatus,
      overSession: oi.overSession,
      tradedAt: d.localTradedAt || '',
      currency: d.currencyType ? (d.currencyType.code || 'USD') : 'USD',
      overPrice: d.overMarketPriceInfo ? num(d.overMarketPriceInfo.overPrice) : null,
      overTradedAt: d.overMarketPriceInfo ? (d.overMarketPriceInfo.localTradedAt || '') : '',
      marketDetail: String(d.marketStatusDetailType || '').toLowerCase()
    };
  }

  var SISE_ROW_RE = /\[\s*"(\d{8}|\d{12})"\s*,\s*(null|[-\d.]+)\s*,\s*(null|[-\d.]+)\s*,\s*(null|[-\d.]+)\s*,\s*(null|[-\d.]+)\s*,\s*(null|[-\d.]+)(?:\s*,\s*(null|[-\d.]+))?\s*\]/g;

  function parseSise(text, isMinute) {
    var out = [];
    var m;
    SISE_ROW_RE.lastIndex = 0;
    while ((m = SISE_ROW_RE.exec(text)) !== null) {
      var t = m[1];
      var o = num(m[2]), h = num(m[3]), l = num(m[4]), c = num(m[5]), v = num(m[6]) || 0;
      if (c == null) continue;
      out.push({ t: t, o: o == null ? c : o, h: h == null ? c : h, l: l == null ? c : l, c: c, v: v });
    }
    out.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });
    if (isMinute) {
      var prevCum = 0, prevDate = '';
      for (var i = 0; i < out.length; i++) {
        var d = out[i].t.slice(0, 8);
        if (d !== prevDate) { prevDate = d; prevCum = 0; }
        var cum = out[i].v;
        out[i].v = Math.max(0, cum - prevCum);
        prevCum = cum;
      }
    }
    return out;
  }

  function fetchQuotesRaw(codes, market) {
    market = market || currentMarket;
    var url = 'https://polling.finance.naver.com/api/realtime/' +
      (market === 'US' ? 'worldstock/stock/' : 'domestic/stock/') + codes.join(',');
    return nativeFetch(url).then(function (text) {
      var json = JSON.parse(text);
      var datas = json.datas || [];
      var map = {};
      datas.forEach(function (d) {
        if (!d) return;
        if (market === 'US') {
          var q = parseUsQuote(d);
          if (q.code) map[q.code] = q;
        } else if (d.itemCode) {
          map[d.itemCode] = parseQuote(d);
        }
      });
      return map;
    });
  }

  function refreshQuotes() {
    if (quotePromise) return quotePromise;
    var codes = allCodes();
    // v1.6.8: 상세 화면을 보고 있는 종목은 관심 종목에 없어도 함께 갱신한다.
    if (isDetailActive() && currentCode && codes.indexOf(currentCode) < 0) codes.push(currentCode);
    // v1.8.0: 미체결 예약 주문 · 목표가 알림 종목도 현재 시장 기준으로 함께 갱신한다.
    pendingOrders.forEach(function (o) {
      if (o.market === currentMarket && codes.indexOf(o.code) < 0) codes.push(o.code);
    });
    Object.keys(priceAlerts).forEach(function (pc) {
      if (priceAlerts[pc].market === currentMarket && codes.indexOf(pc) < 0) codes.push(pc);
    });
    if (!codes.length) {
      quotes = {};
      updateListQuotes();
      updateHeaderStatus();
      return Promise.resolve();
    }
    var epoch = stateEpoch;
    var market = currentMarket;
    // 종목이 많아지면 URL이 길어지므로 60개씩 나눠 요청
    var chunks = [];
    for (var i = 0; i < codes.length; i += 60) chunks.push(codes.slice(i, i + 60));
    quotePromise = Promise.all(chunks.map(function (ch) { return fetchQuotesRaw(ch, market); })).then(function (maps) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      var map = {};
      maps.forEach(function (m) { Object.keys(m).forEach(function (k) { map[k] = m[k]; }); });
      quotes = map;
      cacheWidgetQuotes(map, market);
      lastQuoteAt = Date.now();
      quoteError = null;
      // v1.8.0: 시세 갱신 때 예약 주문 체결 조건 · 급등락/목표가 알림을 검사한다.
      checkPendingOrders(map);
      checkPriceAlerts(map, market);
      updateListQuotes();
      updateHeaderStatus();
      if (currentCode) updateDetailQuote();
      syncWidgetDataNative();
    }, function (err) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      quoteError = err;
      updateHeaderStatus();
    }).then(function () {
      if (epoch === stateEpoch) quotePromise = null;
    });
    return quotePromise;
  }

  /* ---------- 코스피 · 코스닥 / 미국 3대 지수 ---------- */
  var indicesPromise = null;
  function refreshIndices() {
    if (indicesPromise) return indicesPromise;
    var epoch = stateEpoch;
    var market = currentMarket;
    var url = market === 'US'
      ? 'https://polling.finance.naver.com/api/realtime/worldstock/index/.INX,.IXIC,.DJI'
      : 'https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI,KOSDAQ';
    indicesPromise = nativeFetch(url).then(function (text) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      var j = JSON.parse(text);
      var datas = j.datas || [];
      var map = {};
      datas.forEach(function (d) {
        if (!d) return;
        var code = market === 'US' ? (d.reutersCode || d.itemCode) : d.itemCode;
        if (!code) return;
        var dir = (d.compareToPreviousPrice && d.compareToPreviousPrice.name) || 'EVEN';
        var price = num(d.closePriceRaw); if (price == null) price = num(d.closePrice);
        var change = num(d.compareToPreviousClosePriceRaw); if (change == null) change = num(d.compareToPreviousClosePrice);
        var ratio = num(d.fluctuationsRatioRaw); if (ratio == null) ratio = num(d.fluctuationsRatio);
        map[code] = {
          code: code, name: (market === 'US' ? (d.indexName || code) : (d.stockName || code)),
          price: price, change: change, ratio: ratio, dir: dir,
          marketStatus: d.marketStatus || ''
        };
      });
      indices = map;
      // 📱 v1.10.0: 위젯 지수 3칸(코스피·코스닥·나스닥) 캐시 — 시장을 바꿔도 둘 다 유지한다
      if (market === 'US') {
        var ixi = map['.IXIC'];
        if (ixi) {
          widgetIndices.NASDAQ = { name: '나스닥', price: ixi.price, ratio: ixi.ratio, dir: ixi.dir };
          widgetNasdaqAt = Date.now();
        }
      } else {
        if (map.KOSPI) widgetIndices.KOSPI = { name: '코스피', price: map.KOSPI.price, ratio: map.KOSPI.ratio, dir: map.KOSPI.dir };
        if (map.KOSDAQ) widgetIndices.KOSDAQ = { name: '코스닥', price: map.KOSDAQ.price, ratio: map.KOSDAQ.ratio, dir: map.KOSDAQ.dir };
        // 📱 v1.10.1: 국내 주식 화면에서도 나스닥 지수를 위젯용으로 함께 받아 둔다 (예전에는 미국 화면을 열어야만 채워졌다)
        refreshWidgetNasdaq(false);
      }
      renderIndexBar();
      syncWidgetDataNative();
      if (market === 'US') fetchUsdKrw(false);   // 💵 v1.10.0: 미국 화면 3초 주기 갱신에 맞춰 USD/KRW 환율 배지도 갱신 (10초 캐시)
    }).catch(function () {}).then(function () {
      if (epoch === stateEpoch && market === currentMarket) indicesPromise = null;
    });
    return indicesPromise;
  }

  /* 📱 v1.10.1: 위젯 전용 나스닥(.IXIC) 지수 조회 — 국내 화면에서도 30초마다 갱신해 위젯 3번째 칸이 비지 않게 한다.
   *  네이버 금융 polling worldstock 응답: datas[].reutersCode = '.IXIC', closePriceRaw = '25187.15',
   *  fluctuationsRatioRaw = '0.63', compareToPreviousPrice.name = 'RISING' (curl HTTP 200 확인). */
  function refreshWidgetNasdaq(force) {
    if (widgetNasdaqPromise) return widgetNasdaqPromise;
    if (!force && widgetNasdaqAt && (Date.now() - widgetNasdaqAt) < WIDGET_NASDAQ_TTL_MS) return Promise.resolve();
    widgetNasdaqPromise = nativeFetch(URL_INDEX_US_IXIC).then(function (text) {
      var j = JSON.parse(text);
      var datas = j.datas || [];
      datas.forEach(function (d) {
        if (!d) return;
        var code = String(d.reutersCode || d.symbolCode || d.itemCode || '').toUpperCase();
        var nm = String(d.indexName || d.stockName || '');
        if (code !== '.IXIC' && code !== 'IXIC' && code !== '^IXIC' && nm.indexOf('나스닥') < 0) return;
        var price = num(d.closePriceRaw); if (price == null) price = num(d.closePrice);
        if (price == null) return;
        var ratio = num(d.fluctuationsRatioRaw); if (ratio == null) ratio = num(d.fluctuationsRatio);
        var dir = (d.compareToPreviousPrice && d.compareToPreviousPrice.name) || 'EVEN';
        widgetIndices.NASDAQ = { name: '나스닥', price: price, ratio: ratio == null ? 0 : ratio, dir: dir };
        widgetNasdaqAt = Date.now();
      });
      syncWidgetDataNative();
    }).catch(function () {}).then(function () {
      widgetNasdaqPromise = null;
    });
    return widgetNasdaqPromise;
  }

  /* v1.8.0: 지수 카드 오른쪽 상태 배지 — 주말에 닫혀 있으면 장마감 대신 휴장 (한국·미국 공통) */
  function indexStatusBadgeText(d, market, nowMs) {
    var ms = String(d && d.marketStatus || '').toUpperCase();
    var weekend = isMarketWeekend(market, nowMs);
    if (ms === 'OPEN') return '장중';
    if (ms === 'CLOSE') return weekend ? '휴장' : '장마감';
    return weekend ? '휴장' : '';
  }
  function indexStatusBadgeHtml(d, market, nowMs) {
    var t = indexStatusBadgeText(d, market, nowMs);
    return t ? '<span class="idx-status">' + t + '</span>' : '';
  }

  function renderIndexBar(nowMs) {
    var el = document.getElementById('indexBar');
    if (!el) return;
    el.classList.toggle('three', isUS());
    if (isUS()) {
      var defs = [
        { k: '.INX', label: 'S&P 500' },
        { k: '.IXIC', label: '나스닥/NASDAQ' },
        { k: '.DJI', label: '다우존스/DOW JONES' }
      ];
      el.innerHTML = defs.map(function (def) {
        var d = indices[def.k];
        var label = def.label;
        if (!d) {
          return '<div class="idx-card"><div class="idx-head"><span class="idx-name">' + label + '</span></div>' +
            '<div class="idx-val flat">—</div><div class="idx-chg flat">불러오는 중…</div></div>';
        }
        var cls = d.dir === 'RISING' ? 'up' : d.dir === 'FALLING' ? 'down' : 'flat';
        var ar = d.dir === 'RISING' ? '▲' : d.dir === 'FALLING' ? '▼' : '−';
        return '<div class="idx-card">' +
          '<div class="idx-head"><span class="idx-name">' + esc(label) + '</span>' +
            indexStatusBadgeHtml(d, 'US', nowMs) + '</div>' +
          '<div class="idx-val">' + fmt2(d.price) + '</div>' +
          '<div class="idx-chg ' + cls + '">' + ar + ' ' + fmt2(Math.abs(d.change == null ? 0 : d.change)) + ' (' + signedPct(d.ratio) + ')</div>' +
        '</div>';
      }).join('');
      return;
    }
    el.innerHTML = ['KOSPI', 'KOSDAQ'].map(function (k) {
      var d = indices[k];
      var label = k === 'KOSPI' ? '코스피/KOSPI' : '코스닥/KOSDAQ';
      if (!d) {
        return '<div class="idx-card"><div class="idx-head"><span class="idx-name">' + label + '</span></div>' +
          '<div class="idx-val flat">—</div><div class="idx-chg flat">불러오는 중…</div></div>';
      }
      var cls = d.dir === 'RISING' ? 'up' : d.dir === 'FALLING' ? 'down' : 'flat';
      var ar = d.dir === 'RISING' ? '▲' : d.dir === 'FALLING' ? '▼' : '−';
      return '<div class="idx-card">' +
        '<div class="idx-head"><span class="idx-name">' + label + '</span>' +
          indexStatusBadgeHtml(d, 'KR', nowMs) + '</div>' +
        '<div class="idx-val">' + fmt2(d.price) + '</div>' +
        '<div class="idx-chg ' + cls + '">' + ar + ' ' + fmt2(Math.abs(d.change == null ? 0 : d.change)) + ' (' + signedPct(d.ratio) + ')</div>' +
      '</div>';
    }).join('');
  }

  /* ---------- 📰 관심 종목 실시간 뉴스 ---------- */
  function decodeEntities(s) {
    return String(s == null ? '' : s)
      .replace(/&quot;/g, '"').replace(/&#0*34;/g, '"').replace(/&#x0*22;/gi, '"')
      .replace(/&#0*39;/g, "'").replace(/&#x0*27;/gi, "'").replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&');
  }

  /* 관심 종목(나의 관심 종목 + 모든 카테고리)에서 중복 없이 최대 12개 코드
     · 한국 주식 창: 한국 종목 코드(6자리 숫자, ^\d{6}$)만
     · 미국 주식 창: 미국 티커(영문 포함, AAPL.O · NVDA.O · TSM 등)만 — 시장 뉴스가 서로 섞이지 않게 한다 */
  var KR_NEWS_CODE_RE = /^\d{6}$/;
  var US_NEWS_CODE_RE = /^(?=.*[A-Z])[A-Z0-9.]{1,12}$/;
  function newsCodes() {
    var re = currentMarket === 'US' ? US_NEWS_CODE_RE : KR_NEWS_CODE_RE;
    var out = [];
    for (var gi = 0; gi < watchlist.groups.length && out.length < NEWS_MAX_CODES; gi++) {
      var stocks = watchlist.groups[gi].stocks || [];
      for (var si = 0; si < stocks.length && out.length < NEWS_MAX_CODES; si++) {
        var code = String(stocks[si].code || '').toUpperCase();
        if (code && re.test(code) && out.indexOf(code) < 0) out.push(code);
      }
    }
    return out;
  }

  /* 네이버 종목 뉴스 응답([{total, items:[...]}, ...])을 기사 목록으로 변환 */
  function parseNewsBlocks(text, code, stockName) {
    var out = [];
    var blocks;
    try { blocks = JSON.parse(text); } catch (e) { return out; }
    if (!Array.isArray(blocks)) return out;
    blocks.forEach(function (blk) {
      var items = (blk && Array.isArray(blk.items)) ? blk.items : [];
      items.forEach(function (it) {
        if (!it) return;
        var officeId = String(it.officeId || '');
        var articleId = String(it.articleId || '');
        if (!officeId || !articleId) return;
        var dt = String(it.datetime || '').replace(/[^0-9]/g, '');
        var url = it.mobileNewsUrl || ('https://n.news.naver.com/mnews/article/' + officeId + '/' + articleId);
        var title = decodeEntities(it.titleFull || it.title || '');
        if (!title) return;
        out.push({
          key: officeId + ':' + articleId,
          officeId: officeId, articleId: articleId,
          officeName: String(it.officeName || ''),
          datetime: dt,
          title: title,
          url: String(url),
          code: code,
          name: stockName || code
        });
      });
    });
    return out;
  }

  function fetchNewsFor(code, stockName) {
    var url = 'https://m.stock.naver.com/api/news/stock/' + encodeURIComponent(code) +
      '?page=1&pageSize=' + NEWS_PAGE_SIZE;
    return nativeFetch(url).then(function (text) {
      return { ok: true, code: code, list: parseNewsBlocks(text, code, stockName) };
    }, function () {
      return { ok: false, code: code, list: [] };
    });
  }

  /* officeId:articleId 기준 중복 제거(먼저 나온 종목명 유지) → datetime 내림차순 → 최신 15건 */
  function mergeNewsLists(lists) {
    var seen = {};
    var out = [];
    (lists || []).forEach(function (list) {
      (list || []).forEach(function (n) {
        if (!n || !n.key || seen[n.key]) return;
        seen[n.key] = true;
        out.push(n);
      });
    });
    out.sort(function (a, b) {
      if (a.datetime !== b.datetime) return a.datetime < b.datetime ? 1 : -1;
      if (a.key < b.key) return -1;
      if (a.key > b.key) return 1;
      return 0;
    });
    return out.slice(0, NEWS_KEEP_COUNT);
  }

  function refreshNews(force) {
    if (newsPromise && !force) return newsPromise;
    var codes = newsCodes();
    if (!codes.length) {
      newsSeq++;
      newsPromise = null;
      news.items = [];
      news.status = 'empty';
      news.error = null;
      news.expanded = false;
      news.fetchedAt = Date.now();
      renderNews();
      return Promise.resolve();
    }
    var names = {};
    watchlist.groups.forEach(function (g) {
      (g.stocks || []).forEach(function (s) { if (!names[s.code]) names[s.code] = s.name || s.code; });
    });
    var seq = ++newsSeq;
    var epoch = stateEpoch;
    var market = currentMarket;
    if (!news.items.length) {
      news.status = 'loading';
      news.error = null;
      renderNews();
    }
    var p = Promise.all(codes.map(function (c) { return fetchNewsFor(c, names[c] || c); })).then(function (results) {
      if (seq !== newsSeq || epoch !== stateEpoch || market !== currentMarket) { if (epoch === stateEpoch && market === currentMarket && newsPromise === p) newsPromise = null; return; }
      var lists = [];
      var okCount = 0;
      (results || []).forEach(function (r) {
        if (r && r.ok) { okCount++; lists.push(r.list || []); }
      });
      if (okCount === 0) {
        news.error = '뉴스를 불러오지 못했습니다.';
        if (!news.items.length) news.status = 'error';
      } else {
        news.items = mergeNewsLists(lists);
        news.status = news.items.length ? 'ready' : 'empty';
        news.error = null;
        news.fetchedAt = Date.now();
        if (news.expanded && news.items.length <= NEWS_COLLAPSED_COUNT) news.expanded = false;
      }
      newsPromise = null;
      renderNews();
    }, function () {
      if (seq !== newsSeq || epoch !== stateEpoch || market !== currentMarket) { if (epoch === stateEpoch && market === currentMarket && newsPromise === p) newsPromise = null; return; }
      news.error = '뉴스를 불러오지 못했습니다.';
      if (!news.items.length) news.status = 'error';
      newsPromise = null;
      renderNews();
    });
    newsPromise = p;
    return p;
  }

  function newsTimeText(dt) {
    if (!dt || dt.length < 12) return '';
    return dt.slice(4, 6) + '.' + dt.slice(6, 8) + ' ' + dt.slice(8, 10) + ':' + dt.slice(10, 12);
  }

  function newsRowHtml(n) {
    return '<button type="button" class="news-row" data-news-url="' + esc(n.url) + '" data-news-key="' + esc(n.key) + '">' +
      '<div class="news-row-title">' + esc(n.title) + '</div>' +
      '<div class="news-row-meta">' +
        '<span class="news-stock-badge">[' + esc(n.name) + ']</span>' +
        '<span class="news-press">' + esc(n.officeName) + '</span>' +
        '<span class="news-time">' + esc(newsTimeText(n.datetime)) + '</span>' +
      '</div>' +
    '</button>';
  }

  function newsVisibleCount() {
    var cap = news.expanded ? NEWS_EXPANDED_MAX : NEWS_COLLAPSED_COUNT;
    return Math.min(news.items.length, cap);
  }

  function renderNews() {
    var listEl = document.getElementById('newsList');
    if (listEl) {
      if (!news.items.length) {
        var msg = news.status === 'empty' ? '관심 종목 관련 뉴스가 아직 없습니다.'
          : news.status === 'error' ? (news.error || '뉴스를 불러오지 못했습니다.')
          : news.status === 'loading' ? '뉴스를 불러오는 중…'
          : '뉴스를 불러오는 중…';
        listEl.innerHTML = '<div class="news-empty">' + esc(msg) + '</div>';
      } else {
        var n = newsVisibleCount();
        var html = '';
        for (var i = 0; i < n; i++) html += newsRowHtml(news.items[i]);
        listEl.innerHTML = html;
      }
    }
    var canExpand = news.items.length > NEWS_COLLAPSED_COUNT && Math.min(news.items.length, NEWS_EXPANDED_MAX) > NEWS_COLLAPSED_COUNT;
    if (news.expanded && !canExpand) news.expanded = false;
    var moreBtn = document.getElementById('btnNewsMore');
    if (moreBtn) {
      if (canExpand) {
        moreBtn.classList.remove('hidden');
        moreBtn.setAttribute('aria-expanded', news.expanded ? 'true' : 'false');
        moreBtn.textContent = news.expanded ? '접기'
          : ('더보기 (' + (Math.min(news.items.length, NEWS_EXPANDED_MAX) - NEWS_COLLAPSED_COUNT) + ')');
      } else {
        moreBtn.classList.add('hidden');
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.textContent = '더보기';
      }
    }
    var updEl = document.getElementById('newsUpdated');
    if (updEl) {
      if (news.error && news.items.length) updEl.textContent = '갱신 실패 · ' + fmtTime(new Date(news.fetchedAt));
      else if (news.error && !news.items.length) updEl.textContent = '오류';
      else if (news.fetchedAt) updEl.textContent = fmtTime(new Date(news.fetchedAt)) + ' 갱신';
      else if (news.status === 'loading') updEl.textContent = '불러오는 중…';
      else updEl.textContent = '';
    }
  }

  function toggleNewsMore() {
    if (news.expanded) {
      news.expanded = false;
    } else if (news.items.length > NEWS_COLLAPSED_COUNT) {
      news.expanded = true;
    }
    renderNews();
    if (!news.expanded) {
      var listEl = document.getElementById('newsList');
      if (listEl) listEl.scrollTop = 0;
    }
  }

  function openNewsUrl(url) {
    var u = String(url == null ? '' : url);
    if (!/^https:\/\//i.test(u)) return;
    try {
      if (bridge && typeof bridge.openUrl === 'function') { bridge.openUrl(u); return; }
    } catch (e) {}
    try { window.open(u, '_blank', 'noopener'); } catch (e2) {}
  }

  function onNewsListClick(e) {
    var t = e && e.target;
    /* 🔗 v2.1.9: 뉴스의 [종목명] 배지를 누르면 그 종목 상세로 이동 (제목·나머지 영역은 기존처럼 기사 열기)
     *  - 배지 HTML 은 그대로 두고(기존 구조 유지) 클릭된 행의 data-news-key 로 news.items 의 code/name 을 찾는다 */
    var badge = t && t.closest ? t.closest('.news-stock-badge') : null;
    if (badge) {
      var bRow = t.closest ? t.closest('.news-row') : null;
      var bKey = bRow && bRow.getAttribute ? bRow.getAttribute('data-news-key') : '';
      var hit = null;
      for (var i = 0; i < news.items.length; i++) {
        if (news.items[i] && news.items[i].key === bKey) { hit = news.items[i]; break; }
      }
      if (hit && hit.code) {
        if (e.stopPropagation) e.stopPropagation();
        if (e.preventDefault) e.preventDefault();
        openStockDetailFromLink(hit.code, hit.name || hit.code, currentMarket);
        return;
      }
    }
    var row = t && t.closest ? t.closest('.news-row') : null;
    if (!row) return;
    openNewsUrl(row.getAttribute('data-news-url'));
  }

  function onNewsRefreshClick() {
    var btn = document.getElementById('btnNewsRefresh');
    if (btn && btn.classList) {
      btn.classList.add('spinning');
      setTimeout(function () { btn.classList.remove('spinning'); }, 700);
    }
    refreshNews(true);
  }

  /* ---------- 🔥 오늘의 추천종목 TOP 5 ---------- */
  function roundTo(v, digits) {
    if (v == null || !isFinite(v)) return v;
    var f = Math.pow(10, digits || 0);
    return Math.round(v * f) / f;
  }

  /* preview/_pick_analyze 와 같은 경량 지표·점수 계산 */
  function pickAnalyzeFromCandles(candles) {
    if (!candles || candles.length < 60) return null;
    var closes = [], highs = [], lows = [], vols = [];
    for (var i = 0; i < candles.length; i++) {
      var c = candles[i];
      if (!c || num(c.c) == null) continue;
      var cc = num(c.c);
      closes.push(cc);
      highs.push(num(c.h) == null ? cc : num(c.h));
      lows.push(num(c.l) == null ? cc : num(c.l));
      vols.push(num(c.v) || 0);
    }
    var n = closes.length;
    if (n < 60) return null;
    var last = closes[n - 1];
    var ma5 = calcSMA(closes, 5), ma20 = calcSMA(closes, 20), ma60 = calcSMA(closes, 60);
    var macd = calcMACD(closes, 12, 26, 9);
    var hist = macd.hist;
    var rsi = calcRSI(closes, 14)[n - 1];
    var bb = calcBB(closes, 20, 2);
    var bUp = bb.upper[n - 1], bLo = bb.lower[n - 1];
    var vol5 = 0;
    if (n >= 6) {
      for (var v = n - 6; v <= n - 2; v++) vol5 += vols[v];
      vol5 /= 5;
    } else {
      vol5 = vols[n - 1];
    }
    var volRatio = vol5 ? vols[n - 1] / vol5 : 0;
    var prev = closes[n - 2];
    var chg = prev ? ((closes[n - 1] - prev) / prev * 100) : 0;

    var score = 0;
    var tags = [];
    if (ma5[n - 1] > ma20[n - 1] && last > ma20[n - 1]) {
      score += 1; tags.push('5일선 위 단기 강세');
    } else if (ma5[n - 1] < ma20[n - 1] && last < ma20[n - 1]) {
      score -= 1;
    }
    if (ma20[n - 1] > ma60[n - 1]) {
      score += 0.5; tags.push('중기 추세 상승');
    } else {
      score -= 0.5;
    }
    if (rsi != null) {
      if (rsi <= 30) {
        score += 1; tags.push('RSI ' + Math.round(rsi) + ' 과매도');
      } else if (rsi >= 70) {
        score -= 1; tags.push('RSI ' + Math.round(rsi) + ' 과매수');
      }
    }
    if (hist[n - 1] > 0) score += 0.5; else score -= 0.5;
    if (volRatio >= 1.5 && chg > 0) {
      score += 0.5; tags.push('거래량 ' + volRatio.toFixed(1) + '배');
    }
    if (last > bUp) score -= 0.5;
    else if (last < bLo) score += 0.5;

    function roundedUnique(vals, asc) {
      var seen = {}, out = [];
      vals.forEach(function (val) {
        if (val == null || !isFinite(val)) return;
        var r = Math.round(val);
        if (!seen[r]) { seen[r] = true; out.push(r); }
      });
      out.sort(function (a, b) { return asc ? a - b : b - a; });
      return out;
    }
    var hi20 = -Infinity, hi60 = -Infinity, lo20 = Infinity, lo60 = Infinity;
    for (var k = Math.max(0, n - 20); k < n; k++) {
      if (highs[k] > hi20) hi20 = highs[k];
      if (lows[k] < lo20) lo20 = lows[k];
    }
    for (var k2 = Math.max(0, n - 60); k2 < n; k2++) {
      if (highs[k2] > hi60) hi60 = highs[k2];
      if (lows[k2] < lo60) lo60 = lows[k2];
    }
    var resCands = roundedUnique(
      [ma20[n - 1], ma60[n - 1], bUp, hi20, hi60].filter(function (v) { return v != null && v >= last * 1.005; }), true);
    if (!resCands.length) resCands = [Math.round(last * 1.05)];
    var supCands = roundedUnique(
      [ma20[n - 1], ma60[n - 1], bLo, lo20, lo60].filter(function (v) { return v != null && v <= last * 0.995; }), false);
    if (!supCands.length) supCands = [Math.round(last * 0.95)];

    return {
      score: roundTo(score, 1),
      rsi: rsi != null ? roundTo(rsi, 1) : null,
      volRatio: roundTo(volRatio, 2),
      chg: roundTo(chg, 1),
      /* ⚡ v2.1.5: 일중 변동폭 = (고가 − 저가) ÷ 전일 종가 × 100 */
      dayHigh: roundTo(highs[n - 1], 4), dayLow: roundTo(lows[n - 1], 4), prevClose: prev,
      rangePct: prev ? roundTo((highs[n - 1] - lows[n - 1]) / prev * 100, 1) : null,
      buy: supCands[0],
      sell: resCands[0],
      reason: tags.slice(0, 3).join(' · ') || '추세 지표 혼조'
    };
  }

  /* ⚡ v2.1.5: 추천종목 TOP 5 — 거래대금 · 일중 변동폭 주도주 */
  function pickIsUsMarket(p) {
    var m = String((p && p.market) || '').trim();
    var mu = m.toUpperCase();
    if (mu === 'US' || mu === 'USA' || mu === 'USD') return true;
    if (m === '코스피' || m === '코스닥' || mu === 'KR' || mu === 'KOSPI' || mu === 'KOSDAQ') return false;
    return !!m;   // 그 외 거래소명(NASDAQ·NYSE 등)은 미국
  }
  /* 거래대금(원화) → `4조 1,800억` · `7,240억` · `4,320만` */
  function fmtPickKrwValue(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return '—';
    if (n >= 1e12) {
      var jo = Math.floor(n / 1e12);
      var eok = Math.floor((n - jo * 1e12) / 1e8);
      return jo + '조 ' + fmtNum(eok) + '억';
    }
    if (n >= 1e8) return fmtNum(Math.round(n / 1e8)) + '억';
    if (n >= 1e4) return fmtNum(Math.round(n / 1e4)) + '만';
    return fmtNum(Math.round(n)) + '원';
  }
  /* 거래대금(달러) → `$12.3억` · `$24.5M` · `$980K` */
  function fmtPickUsdValue(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return '—';
    if (n >= 1e8) return '$' + (n / 1e8).toFixed(2).replace(/\.?0+$/, '') + '억';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return '$' + Math.round(n);
  }
  function fmtPickTradeValue(p) {
    var v = (p && p.tradeValueLocal != null && isFinite(Number(p.tradeValueLocal))) ? Number(p.tradeValueLocal) : null;
    if (v == null || !(v > 0)) return '—';
    return pickIsUsMarket(p) ? fmtPickUsdValue(v) : fmtPickKrwValue(v);
  }
  function fmtPickRangeText(p) {
    var r = (p && p.rangePct != null && isFinite(Number(p.rangePct))) ? Number(p.rangePct) : null;
    if (r == null) return '—';
    return r.toFixed(1) + '%';
  }
  /* 조건별 자동 태그 — 🔥 고변동 단타 · ⚡ 거래대금 폭발 · 📈 수급 주도 */
  function pickMomentumTag(p) {
    var range = (p && p.rangePct != null && isFinite(Number(p.rangePct))) ? Number(p.rangePct) : null;
    var pct = Number(p && p.pct) || 0;
    var volRatio = Number(p && p.volRatio) || 0;
    var volRank = (p && p.valueRankPct != null && isFinite(Number(p.valueRankPct))) ? Number(p.valueRankPct) : null;
    if (range != null && range >= 10) return { key: 'volatile', label: '🔥 고변동 단타' };
    if (volRank != null && volRank >= 70) return { key: 'value', label: '⚡ 거래대금 폭발' };
    if (pct > 0 && (volRatio >= 1.2 || pct >= 2)) return { key: 'flow', label: '📈 수급 주도' };
    if (range != null && range >= 5) return { key: 'volatile', label: '🔥 고변동 단타' };
    if (p && p.tradeValueLocal != null) return { key: 'value', label: '⚡ 거래대금 폭발' };
    return { key: 'flow', label: '📈 수급 주도' };
  }
  function pickApplyMomentumMeta(p) {
    var tag = pickMomentumTag(p);
    p.momTag = tag.key;
    p.momTagLabel = tag.label;
    p.tradeValueText = fmtPickTradeValue(p);
    p.rangeText = fmtPickRangeText(p);
    return p;
  }

  function selectPicks(cands, metrics) {
    var picked = [];
    (cands || []).forEach(function (p, idx) {
      var m = metrics && metrics[idx];
      if (!m) return;
      var item = {};
      Object.keys(p).forEach(function (k) { item[k] = p[k]; });
      Object.keys(m).forEach(function (k) { item[k] = m[k]; });
      var rsiV = m.rsi || 0;
      if (rsiV >= 70) { item.label = '과열 주의'; item.tone = 'warn'; }
      else if (rsiV >= 60) { item.label = '단기 과열'; item.tone = 'warn2'; }
      else if (m.score >= 2) { item.label = '매수 우위'; item.tone = 'up'; }
      else if (m.score <= -2) { item.label = '매도 우위'; item.tone = 'down'; }
      else { item.label = '관찰'; item.tone = 'flat'; }
      item.reason = rsiV ? (m.reason + ' · RSI ' + Math.round(rsiV)) : m.reason;
      item.pickScore = m.score + Math.min(m.volRatio, 3) * 0.2
        - (rsiV >= 70 ? 1.0 : 0) - (rsiV >= 78 ? 1.5 : 0);
      item.rangePct = (m.rangePct != null) ? m.rangePct : ((p.rangePct != null) ? p.rangePct : null);
      picked.push(item);
    });
    /* ⚡ v2.1.5: 거래대금 · 일중 변동폭이 큰 주도주를 우선 반영 — 후보군 내 백분위(0~100)로 정규화해 가산 */
    var valueList = picked.map(function (p) { return (p.tradeValueLocal != null && isFinite(Number(p.tradeValueLocal))) ? Number(p.tradeValueLocal) : -1; });
    var rangeList = picked.map(function (p) { return (p.rangePct != null && isFinite(Number(p.rangePct))) ? Number(p.rangePct) : -1; });
    function pickPercentile(list, v) {
      if (!(v >= 0)) return null;
      var total = 0, below = 0;
      for (var i = 0; i < list.length; i++) { if (list[i] >= 0) { total += 1; if (list[i] <= v) below += 1; } }
      if (total <= 1) return 100;
      return Math.round((below - 1) / (total - 1) * 100);
    }
    picked.forEach(function (p, idx) {
      p.valueRankPct = pickPercentile(valueList, valueList[idx]);
      p.rangeRankPct = pickPercentile(rangeList, rangeList[idx]);
      var leadership = 0;
      if (p.valueRankPct != null) leadership += (p.valueRankPct / 100) * 1.2;   // 거래대금 비중
      if (p.rangeRankPct != null) leadership += (p.rangeRankPct / 100) * 0.8;    // 일중 변동폭 비중
      p.pickScore = (Number(p.pickScore) || 0) + leadership;
      pickApplyMomentumMeta(p);
    });
    picked.sort(function (a, b) { return b.pickScore - a.pickScore; });
    var top = picked.filter(function (p) { return p.score >= 0.5 && (p.rsi || 0) < 72; }).slice(0, PICKS_LIMIT);
    var need = PICKS_LIMIT - top.length;
    if (need > 0) {
      var rest = picked.filter(function (p) { return top.indexOf(p) < 0 && (p.rsi || 0) < 78; });
      top = top.concat(rest.slice(0, need));
    }
    need = PICKS_LIMIT - top.length;
    if (need > 0) {
      var rest2 = picked.filter(function (p) { return top.indexOf(p) < 0; });
      top = top.concat(rest2.slice(0, need));
    }
    // 지표를 계산하지 못한(null) 후보라도 자리가 남으면 최소 카드로 채워 5종목을 보장한다.
    need = PICKS_LIMIT - top.length;
    if (need > 0) {
      var noMetric = [];
      (cands || []).forEach(function (p, idx) {
        if (!p) return;
        if (metrics && metrics[idx]) return;
        if (top.some(function (t) { return t.code === p.code; })) return;
        if (noMetric.some(function (t) { return t.code === p.code; })) return;
        noMetric.push(fallbackPick(p));
      });
      top = top.concat(noMetric.slice(0, need));
    }
    return top.map(function (p) {
      var o = {};
      Object.keys(p).forEach(function (k) { if (k !== 'pickScore') o[k] = p[k]; });
      if (!o.momTagLabel) pickApplyMomentumMeta(o);
      return o;
    });
  }

  function fetchPickMarket(market, label) {
    var url = 'https://m.stock.naver.com/api/stocks/up/' + market + '?page=1&pageSize=20';
    return nativeFetch(url).then(function (text) {
      var j = JSON.parse(text);
      var arr = [];
      (j.stocks || []).forEach(function (s) {
        if (!s || s.stockEndType !== 'stock') return;
        var code = String(s.itemCode || '').toUpperCase();
        if (!CODE_RE.test(code)) return;
        var pct = num(s.fluctuationsRatio);
        if (pct == null) pct = 0;
        var vol = num(s.accumulatedTradingVolume);
        var priceVal = num(s.closePrice);
        /* ⚡ v2.1.5: 거래대금 = 거래량 × 현재가 (API 의 accumulatedTradingValue 는 백만원 단위) */
        var tvMillions = num(s.accumulatedTradingValue);
        var tradeValueLocal = (tvMillions != null && tvMillions > 0) ? tvMillions * 1000000 : ((priceVal != null && vol != null) ? priceVal * vol : null);
        arr.push({
          code: code,
          name: String(s.stockName || code),
          price: priceVal,
          pct: pct,
          market: label,
          volume: vol,
          tradeValueLocal: tradeValueLocal,
          valueText: String(s.accumulatedTradingValueKrwHangeul || '')
        });
      });
      return arr;
    }, function () { return []; });
  }

  function normalizeUsForeignItem(it) {
    if (!it) return null;
    var code = String(it.reutersCode || it.itemCode || '').toUpperCase();
    if (!US_CODE_RE.test(code)) return null;
    var price = num(it.currentPrice); if (price == null) price = num(it.closePrice);
    var pct = num(it.changeRate); if (pct == null) pct = num(it.fluctuationsRatio); if (pct == null) pct = 0;
    var change = num(it.changePrice); if (change == null) change = num(it.compareToPreviousClosePrice);
    var movement = String(it.priceMovement || (it.compareToPreviousPrice && it.compareToPreviousPrice.name) || '').toLowerCase();
    var dir = (movement.indexOf('fall') >= 0 || movement.indexOf('down') >= 0) ? 'FALLING'
      : (movement.indexOf('rise') >= 0 || movement.indexOf('up') >= 0) ? 'RISING'
      : (pct > 0 ? 'RISING' : pct < 0 ? 'FALLING' : 'EVEN');
    var exchange = it.exchangeCode || it.exchange || (it.stockExchangeType && (it.stockExchangeType.nameKor || it.stockExchangeType.name)) || '';
    return {
      code: code,
      name: String(it.itemName || it.stockName || it.name || code),
      price: price,
      pct: pct, ratio: pct,
      change: change, dir: dir,
      volume: num(it.tradingVolume), marketCap: num(it.marketCap),
      tradeValueLocal: (price != null && num(it.tradingVolume) != null) ? price * num(it.tradingVolume) : null,
      exchange: String(exchange || ''), market: String(exchange || '미국')
    };
  }

  function fetchUsForeignList(size, sortDirection) {
    var dir = (sortDirection === 'asc') ? 'asc' : 'desc';
    var url = 'https://stock.naver.com/api/stockSecurity/aggregate/foreignStock' +
      '?type=listing&nationType=USA&size=' + encodeURIComponent(size || 20) +
      '&sortType=changeRate&sortDirection=' + dir;
    return nativeFetch(url).then(function (text) {
      var j = JSON.parse(text);
      var items = j.items || j.stocks || [];
      return items.map(normalizeUsForeignItem).filter(function (x) { return !!x; });
    }, function () { return []; });
  }

  function fetchPickCandidates(market) {
    market = market || currentMarket;
    if (market === 'US') {
      return fetchUsForeignList(PICKS_US_LIST_SIZE).then(function (list) {
        list.sort(function (a, b) { return (num(b.pct) || 0) - (num(a.pct) || 0); });
        return list.slice(0, PICKS_US_CANDIDATE_COUNT);
      });
    }
    return Promise.all([
      fetchPickMarket('KOSPI', '코스피'),
      fetchPickMarket('KOSDAQ', '코스닥')
    ]).then(function (res) {
      var pool = (res[0] || []).concat(res[1] || []);
      pool.sort(function (a, b) {
        var ap = num(a.pct) || 0, bp = num(b.pct) || 0;
        return bp - ap;
      });
      return pool.slice(0, PICKS_CANDIDATE_COUNT);
    });
  }

  // 일봉 캔들이 60봉 미만이라 지표를 계산하지 못한 후보 — 추천 5종목을 비우지 않기 위한 최소 카드
  function fallbackPick(p) {
    var item = {};
    Object.keys(p).forEach(function (k) { item[k] = p[k]; });
    item.score = 0; item.rsi = null; item.volRatio = 0; item.chg = 0;
    item.buy = null; item.sell = null;
    item.rangePct = (p && p.rangePct != null) ? p.rangePct : null;
    item.label = '관찰';
    item.tone = 'flat';
    item.reason = '최근 일봉 데이터 부족 · 지표 보류';
    pickApplyMomentumMeta(item);
    return item;
  }

  function fetchPickAnalyze(code, market) {
    market = market || currentMarket;   // 현재 시장이 아니라 후보가 속한 시장으로 조회(전환 직후 시장 섞임 방지)
    var end = new Date();
    var start = addDays(end, -420);
    if (market === 'US') {
      var usUrl = 'https://api.stock.naver.com/chart/foreign/item/' + encodeURIComponent(code) +
        '?periodType=dayCandle&startDate=' + ymd(start) + '&endDate=' + ymd(end);
      return nativeFetch(usUrl).then(function (text) {
        return pickAnalyzeFromCandles(parseUsCandles(text));
      }, function () { return null; });
    }
    var url = 'https://api.finance.naver.com/siseJson.naver?symbol=' + encodeURIComponent(code) +
      '&requestType=1&startTime=' + ymd(start) + '&endTime=' + ymd(end) + '&timeframe=day';
    return nativeFetch(url).then(function (text) {
      return pickAnalyzeFromCandles(parseSise(text, false));
    }, function () { return null; });
  }

  function loadPicks(force) {
    // 진행 중인 요청이 같은 시장 것이고 강제 갱신이 아니면 재사용한다.
    // (시장이 바뀌었거나 force=true 이면 이전 promise 에 막히지 않고 새로 요청한다)
    if (picksPromise && !force && picksPromiseMarket === currentMarket) return picksPromise;
    var epoch = stateEpoch;
    var market = currentMarket;
    if (!picks.items.length) {
      picks.status = 'loading';
      picks.error = null;
      renderPicks();
    }
    var p = fetchPickCandidates(market).then(function (cands) {
      if (epoch !== stateEpoch || market !== currentMarket) return [];
      if (!cands.length) return [];
      return Promise.all(cands.map(function (c) { return fetchPickAnalyze(c.code, market); })).then(function (metrics) {
        if (epoch !== stateEpoch || market !== currentMarket) return [];
        return selectPicks(cands, metrics);
      });
    }).then(function (out) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      if (out.length) {
        picks.items = out;
        picks.updated = fmtTime(new Date());
        picks.fetchedAt = Date.now();
        picks.status = 'ready';
        picks.error = null;
      } else {
        picks.error = '추천 종목을 불러오지 못했어요';
        if (!picks.items.length) picks.status = 'error';
      }
    }, function () {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      picks.error = '추천 종목을 불러오지 못했어요';
      if (!picks.items.length) picks.status = 'error';
    }).then(function () {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      if (picksPromise === p) { picksPromise = null; picksPromiseMarket = null; }
      renderPicks();
    });
    picksPromise = p;
    picksPromiseMarket = market;
    return p;
  }

  function pickRowHtml(p, i) {
    var cls = p.pct > 0 ? 'up' : p.pct < 0 ? 'down' : 'flat';
    var code = String(p.code || '');
    var mom = p.momTagLabel ? { key: p.momTag || 'flow', label: p.momTagLabel } : pickMomentumTag(p);
    var tvText = p.tradeValueText || fmtPickTradeValue(p);
    var rgText = p.rangeText || fmtPickRangeText(p);
    var meta = p.reason || '';
    if (p.buy != null && p.sell != null) meta += (meta ? ' · ' : '') + '매수 ' + fmtMoney(p.buy) + ' / 목표 ' + fmtMoney(p.sell);
    return '<button type="button" class="pick-row" data-pick-code="' + esc(code) +
        '" data-pick-name="' + esc(p.name) + '" data-pick-market="' + esc(p.market || '') + '">' +
      '<div class="pick-top">' +
        '<span class="pick-rank' + (i < 3 ? ' top3' : '') + '">' + (i + 1) + '</span>' +
        '<div class="pick-main">' +
          '<div class="pick-name"><span class="pick-name-txt">' + esc(p.name) + '</span>' +
            (code ? '<span class="pick-code">' + esc(code) + '</span>' : '') + '</div>' +
          '<div class="pick-tag-row">' +
            '<span class="pick-mom-tag pick-tag-' + esc(mom.key) + '">' + esc(mom.label) + '</span>' +
            '<span class="pick-sig ' + esc(p.tone || 'flat') + '">' + esc(p.label || '관찰') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="pick-px">' +
          '<div class="pp ' + cls + '">' + fmtMoney(p.price) + '</div>' +
          '<div class="pr ' + cls + '">' + signedPct(p.pct) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="pick-stats">' +
        '<div class="pick-stat"><span class="pick-stat-l">거래대금</span><b class="pick-stat-v" data-pick-stat="value">' + esc(tvText) + '</b></div>' +
        '<div class="pick-stat"><span class="pick-stat-l">변동폭</span><b class="pick-stat-v" data-pick-stat="range">' + esc(rgText) + '</b></div>' +
      '</div>' +
      '<div class="pick-meta">' + esc(meta) + '</div>' +
    '</button>';
  }

  function renderPicks() {
    var listEl = document.getElementById('picksList');
    if (listEl) {
      if (!picks.items.length) {
        var msg = picks.status === 'error' ? (picks.error || '추천 종목을 불러오지 못했어요') : '급등주를 살펴보는 중…';
        listEl.innerHTML = '<div class="pick-empty">' + esc(msg) + '</div>';
      } else {
        listEl.innerHTML = picks.items.map(function (p, i) { return pickRowHtml(p, i); }).join('');
      }
    }
    var updEl = document.getElementById('picksUpdated');
    if (updEl) updEl.textContent = picks.updated ? '갱신 ' + picks.updated : '';
  }

  function onPicksClick(e) {
    var row = e && e.target && e.target.closest ? e.target.closest('.pick-row') : null;
    if (!row) return;
    var code = row.getAttribute('data-pick-code');
    if (!code) return;
    openDetail(code, row.getAttribute('data-pick-name') || '', row.getAttribute('data-pick-market') || '');
  }

  function fetchQuoteFor(code) {
    var epoch = stateEpoch;
    var market = currentMarket;
    return fetchQuotesRaw([code], market).then(function (map) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      var keys = Object.keys(map);
      for (var i = 0; i < keys.length; i++) quotes[keys[i]] = map[keys[i]];
      if (currentCode === code) { updateDetailQuote(); updateDetailHeader(); }
      updateListQuotes();
    }).catch(function () {});
  }

  function parseUsCandles(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return []; }
    var arr = [];
    (j.priceInfos || []).forEach(function (p) {
      if (!p) return;
      var c = num(p.closePrice);
      var t = String(p.localDate || '').replace(/[^0-9]/g, '');
      if (c == null || t.length < 8) return;
      var o = num(p.openPrice); if (o == null) o = c;
      var h = num(p.highPrice); if (h == null) h = c;
      var l = num(p.lowPrice); if (l == null) l = c;
      var v = num(p.accumulatedTradingVolume) || 0;
      arr.push({ t: t.slice(0, 8), o: o, h: h, l: l, c: c, v: v });
    });
    arr.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });
    return arr;
  }

  /* v1.9.0: 네이버 국내 분봉 차트 API 응답 파서
   *   https://api.stock.naver.com/chart/domestic/item/{code}/minute5 | minute15 | minute60
   *   → [{ localDateTime:"20261224090000", currentPrice, openPrice, highPrice, lowPrice, accumulatedTradingVolume }] */
  function parseNaverMinuteChart(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return []; }
    if (!Array.isArray(j)) return [];
    var out = [];
    j.forEach(function (row) {
      if (!row) return;
      var t = String(row.localDateTime || '').slice(0, 12);
      var c = num(row.currentPrice);
      if (c == null || t.length < 12) return;
      var o = num(row.openPrice); if (o == null) o = c;
      var h = num(row.highPrice); if (h == null) h = c;
      var l = num(row.lowPrice); if (l == null) l = c;
      var v = num(row.accumulatedTradingVolume) || 0;
      out.push({ t: t, o: o, h: h, l: l, c: c, v: v });
    });
    out.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });
    return out;
  }

  /* v1.9.0: 미국 주식 분봉 — 네이버 외국주식 minute/minute5/minute15/minute60 엔드포인트는 실측 결과 HTTP 200 + 빈 배열([])을
   *   반환해(2026-12-27 조회), Yahoo Finance chart API(interval=1m/5m/15m/60m · includePrePost=false)를 사용한다.
   *   응답: { chart: { result: [{ meta:{exchangeTimezoneName}, timestamp:[UTC 초], indicators:{ quote:[{open,high,low,close,volume}] } }] } }
   *   타임스탬프(UTC 초)는 미국 동부시간(America/New_York · 서머타임 자동)으로 변환해 "YYYYMMDDHHMM" 로 저장한다. */
  function yahooSymbolFor(code) {
    var s = String(code || '').toUpperCase();
    if (/\.(O|K|N|A|P|Q)$/.test(s)) s = s.slice(0, -2);
    if (s.indexOf('.') >= 0) s = s.replace(/\./g, '-');
    return s;
  }

  function parseYahooIntraday(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return []; }
    var res = j && j.chart && j.chart.result && j.chart.result[0];
    if (!res || !Array.isArray(res.timestamp) || !res.indicators || !res.indicators.quote) return [];
    var q = res.indicators.quote[0];
    if (!q) return [];
    var out = [];
    for (var i = 0; i < res.timestamp.length; i++) {
      var c = num(q.close ? q.close[i] : null);
      if (c == null) continue;   // 장외·빈 봉(null)은 건너뛴다
      var o = num(q.open ? q.open[i] : null); if (o == null) o = c;
      var h = num(q.high ? q.high[i] : null); if (h == null) h = c;
      var l = num(q.low ? q.low[i] : null); if (l == null) l = c;
      var v = num(q.volume ? q.volume[i] : null) || 0;
      var p = etTimeParts(Number(res.timestamp[i]) * 1000);
      out.push({
        t: p.y + pad2(p.m) + pad2(p.d) + pad2(p.hh) + pad2(p.mm),
        o: o, h: h, l: l, c: c, v: v
      });
    }
    out.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });
    return out;
  }

  var YAHOO_INTRADAY_MAP = {
    minute: { interval: '1m', range: '1d' },
    min5:   { interval: '5m', range: '5d' },
    min15:  { interval: '15m', range: '1mo' },
    min60:  { interval: '60m', range: '3mo' }
  };

  function fetchCandles(code, tf, marketArg) {
    var epoch = stateEpoch;
    var market = marketArg || currentMarket;   // 요청을 시작한 시장 기준(전환 직후 섞임 방지)
    if (market === 'US') {
      if (tf === 'day') {
        var endD = new Date();
        var startD = addDays(endD, -420);
        var usUrl = 'https://api.stock.naver.com/chart/foreign/item/' + encodeURIComponent(code) +
          '?periodType=dayCandle&startDate=' + ymd(startD) + '&endDate=' + ymd(endD);
        return nativeFetch(usUrl).then(function (text) {
          var usCandles = parseUsCandles(text);
          if (!usCandles.length) throw new Error('차트 데이터가 없습니다.');
          if (epoch === stateEpoch && market === currentMarket) {
            chartCache[code + ':' + tf] = { candles: usCandles, fetchedAt: Date.now() };
          }
          return usCandles;
        });
      }
      var ymap = YAHOO_INTRADAY_MAP[tf];
      if (!ymap) return Promise.reject(new Error('미국 종목은 일봉·분봉만 지원합니다.'));
      var yUrl = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(yahooSymbolFor(code)) +
        '?interval=' + ymap.interval + '&range=' + ymap.range + '&includePrePost=false';
      return nativeFetch(yUrl).then(function (text) {
        var usMin = parseYahooIntraday(text);
        if (!usMin.length) throw new Error('분봉 데이터가 없습니다.');
        if (epoch === stateEpoch && market === currentMarket) {
          chartCache[code + ':' + tf] = { candles: usMin, fetchedAt: Date.now() };
        }
        return usMin;
      });
    }
    if (tf === 'min5' || tf === 'min15' || tf === 'min60') {
      // 국내 5·15·60분봉: api.stock.naver.com/chart/domestic/item/{code}/minute5|minute15|minute60 (실측 200)
      var mUrl = 'https://api.stock.naver.com/chart/domestic/item/' + encodeURIComponent(code) + '/minute' + TF_CONFIG[tf].barMin;
      return nativeFetch(mUrl).then(function (text) {
        var mc = parseNaverMinuteChart(text);
        if (!mc.length) throw new Error('분봉 데이터가 없습니다.');
        if (epoch === stateEpoch && market === currentMarket) {
          chartCache[code + ':' + tf] = { candles: mc, fetchedAt: Date.now() };
        }
        return mc;
      });
    }
    // 국내 일/주/월봉 · 1분봉(siseJson.naver · timeframe=minute, 실측 200)
    var cfg = TF_CONFIG[tf];
    var end = ymd(new Date());
    var start = ymd(addDays(new Date(), -cfg.spanDays));
    var url = 'https://api.finance.naver.com/siseJson.naver?symbol=' + encodeURIComponent(code) +
      '&requestType=1&startTime=' + start + '&endTime=' + end + '&timeframe=' + tf;
    return nativeFetch(url).then(function (text) {
      var candles = parseSise(text, tf === 'minute');
      if (!candles.length) throw new Error('차트 데이터가 없습니다.');
      if (epoch === stateEpoch && market === currentMarket) {
        chartCache[code + ':' + tf] = { candles: candles, fetchedAt: Date.now() };
      }
      return candles;
    });
  }

  function getCandles(code, tf, force) {
    var now = Date.now();
    var ttl = isIntradayTf(tf) ? MINUTE_TTL_MS : DAILY_TTL_MS;
    var epoch = stateEpoch;
    var market = currentMarket;
    var cached;
    if (tf === 'day') cached = dailyCache[code] && dailyCache[code].candles ? dailyCache[code] : null;
    else cached = chartCache[code + ':' + tf] || null;
    if (!force && cached && (now - (cached.fetchedAt || 0)) < ttl) {
      return Promise.resolve(cached.candles);
    }
    return fetchCandles(code, tf, market).then(function (candles) {
      if (tf === 'day' && epoch === stateEpoch && market === currentMarket) {
        dailyCache[code] = { candles: candles, fetchedAt: Date.now(), analysis: analyze(candles) };
        delete dailyError[code];
      }
      return candles;
    });
  }

  function ensureDaily(code, force) {
    return getCandles(code, 'day', force).then(function () { return dailyCache[code]; });
  }

  function ensureAllDaily(force) {
    if (dailyQueueRunning) return Promise.resolve();
    dailyQueueRunning = true;
    var epoch = stateEpoch;
    var market = currentMarket;
    var codes = allCodes();
    var todo = codes.filter(function (c) {
      var e = dailyCache[c];
      return force || !e || !e.candles || (Date.now() - e.fetchedAt) > DAILY_TTL_MS;
    });
    var idx = 0;
    var workerCount = Math.min(4, todo.length);
    var workers = [];
    var runOne = function () {
      if (idx >= todo.length) return Promise.resolve();
      // 시장이 바뀌었으면 남은 큐는 버린다(이전 시장 코드를 새 시장 API로 부르지 않도록)
      if (epoch !== stateEpoch || market !== currentMarket) return Promise.resolve();
      var code = todo[idx++];
      return ensureDaily(code, true).then(function () {
        if (epoch === stateEpoch && market === currentMarket) onDailyUpdated(code);
        return runOne();
      }, function () {
        if (epoch === stateEpoch && market === currentMarket) {
          dailyError[code] = true;
          onDailyUpdated(code);
        }
        return runOne();
      });
    };
    for (var w = 0; w < workerCount; w++) workers.push(runOne());
    return Promise.all(workers).then(function () {
      if (epoch === stateEpoch) dailyQueueRunning = false;
    }, function () { if (epoch === stateEpoch) dailyQueueRunning = false; });
  }

  function onDailyUpdated(code) {
    updateCardSignal(code);
    if (isDetailActive() && currentCode === code) {
      renderAllDetailPanels();
      if (currentTf === 'day' && dailyCache[code] && dailyCache[code].candles) {
        prepareChart(code, 'day', dailyCache[code].candles);
        updateChartInfo(null);
      }
    }
  }

  /* ---------- 오늘 급등주 · 오늘 급락주 (v1.6.6 하락주 추가 · v1.6.7 문구 변경) ---------- */
  function fetchMoversMarket(kind, market) {
    var url = 'https://m.stock.naver.com/api/stocks/' + kind + '/' + market + '?page=1&pageSize=40';
    return nativeFetch(url).then(function (text) {
      var j = JSON.parse(text);
      var arr = (j.stocks || []).filter(function (s) {
        return s && s.stockType === 'domestic' && s.stockEndType === 'stock' && CODE_RE.test(String(s.itemCode || '').toUpperCase());
      }).map(function (s) {
        var price = num(s.closePriceRaw); if (price == null) price = num(s.closePrice);
        var ratio = num(s.fluctuationsRatioRaw); if (ratio == null) ratio = num(s.fluctuationsRatio);
        var chg = num(s.compareToPreviousClosePriceRaw); if (chg == null) chg = num(s.compareToPreviousClosePrice);
        var vol = num(s.accumulatedTradingVolumeRaw); if (vol == null) vol = num(s.accumulatedTradingVolume);
        return {
          code: String(s.itemCode), name: s.stockName || '', market: market,
          price: price, ratio: ratio, change: chg,
          dir: (s.compareToPreviousPrice && s.compareToPreviousPrice.name) || 'RISING',
          volume: vol, valueText: s.accumulatedTradingValueKrwHangeul || ''
        };
      });
      return arr.slice(0, 10);
    });
  }
  function fetchGainersMarket(market) { return fetchMoversMarket('up', market); }
  function fetchLosersMarket(market) { return fetchMoversMarket('down', market); }

  function loadGainers(force) {
    if (gainersPromise) return gainersPromise;
    var epoch = stateEpoch;
    var market = currentMarket;
    var usMode = market === 'US';
    var hasData = usMode ? gainers.US.length > 0 : (gainers.KOSPI.length > 0 || gainers.KOSDAQ.length > 0);
    if (!force && gainers.fetchedAt && (Date.now() - gainers.fetchedAt) < GAINERS_TTL_MS && hasData) {
      renderGainers();
      return Promise.resolve();
    }
    gainers.loading = true;
    gainers.error = null;
    if (!hasData) renderGainers();
    var p = usMode
      ? fetchUsForeignList(20).then(function (list) {
          list.sort(function (a, b) { return (num(b.ratio) || 0) - (num(a.ratio) || 0); });
          return list.slice(0, 20);
        })
      : Promise.all([fetchGainersMarket('KOSPI'), fetchGainersMarket('KOSDAQ')]).then(function (res) {
          return { KOSPI: res[0], KOSDAQ: res[1] };
        });
    gainersPromise = p.then(function (res) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      if (usMode) {
        gainers.US = res || []; gainers.KOSPI = []; gainers.KOSDAQ = [];
      } else {
        gainers.KOSPI = res.KOSPI; gainers.KOSDAQ = res.KOSDAQ; gainers.US = [];
      }
      gainers.fetchedAt = Date.now();
      gainers.error = null;
    }).catch(function (err) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      gainers.error = err;
    }).then(function () {
      if (epoch !== stateEpoch) return;
      gainers.loading = false;
      gainersPromise = null;
      renderGainers();
    });
    return gainersPromise;
  }

  /* v1.6.6: 📉 오늘 급락주 로딩 — 한국은 /api/stocks/down/{KOSPI|KOSDAQ}, 미국은 foreignStock 오름차순(하락률 하위) */
  function loadLosers(force) {
    if (losersPromise) return losersPromise;
    var epoch = stateEpoch;
    var market = currentMarket;
    var usMode = market === 'US';
    var hasData = usMode ? losers.US.length > 0 : (losers.KOSPI.length > 0 || losers.KOSDAQ.length > 0);
    if (!force && losers.fetchedAt && (Date.now() - losers.fetchedAt) < GAINERS_TTL_MS && hasData) {
      renderLosers();
      return Promise.resolve();
    }
    losers.loading = true;
    losers.error = null;
    if (!hasData) renderLosers();
    var p = usMode
      ? fetchUsForeignList(20, 'asc').then(function (list) {
          list.sort(function (a, b) { return (num(a.ratio) || 0) - (num(b.ratio) || 0); });
          return list.slice(0, 20);
        })
      : Promise.all([fetchLosersMarket('KOSPI'), fetchLosersMarket('KOSDAQ')]).then(function (res) {
          return { KOSPI: res[0], KOSDAQ: res[1] };
        });
    losersPromise = p.then(function (res) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      if (usMode) {
        losers.US = res || []; losers.KOSPI = []; losers.KOSDAQ = [];
      } else {
        losers.KOSPI = res.KOSPI; losers.KOSDAQ = res.KOSDAQ; losers.US = [];
      }
      losers.fetchedAt = Date.now();
      losers.error = null;
    }).catch(function (err) {
      if (epoch !== stateEpoch || market !== currentMarket) return;
      losers.error = err;
    }).then(function () {
      if (epoch !== stateEpoch) return;
      losers.loading = false;
      losersPromise = null;
      renderLosers();
    });
    return losersPromise;
  }

  function findGainer(code) {
    var all = isUS() ? gainers.US : gainers.KOSPI.concat(gainers.KOSDAQ);
    for (var i = 0; i < all.length; i++) if (all[i].code === code) return all[i];
    return null;
  }

  function findLoser(code) {
    var all = isUS() ? losers.US : losers.KOSPI.concat(losers.KOSDAQ);
    for (var i = 0; i < all.length; i++) if (all[i].code === code) return all[i];
    return null;
  }

  function gainerMarketLabel(it) {
    if (isUS()) return it.exchange || it.market || '미국';
    return it.market === 'KOSPI' ? '코스피' : '코스닥';
  }

  function moverCardHtml(it, rank, adding) {
    var inGroups = groupsWithStock(it.code);
    var remain = groupsNotContaining(it.code);
    var cls = it.dir === 'FALLING' ? 'down' : it.dir === 'RISING' ? 'up' : 'flat';
    var ar = it.dir === 'FALLING' ? '▼' : it.dir === 'RISING' ? '▲' : '−';
    var mlabel = gainerMarketLabel(it);
    var btn = inGroups.length
      ? '<button class="g-add added" data-gadd="' + esc(it.code) + '" aria-label="' + esc(it.name) + ' 다른 그룹에 추가">✓</button>'
      : '<button class="g-add" data-gadd="' + esc(it.code) + '" aria-label="' + esc(it.name) + ' 그룹에 추가">＋</button>';
    var chooser = '';
    if (adding === it.code) {
      chooser = '<div class="sr-groups"><span class="glabel">' +
        (inGroups.length ? '담긴 그룹: ' + esc(membershipText(inGroups)) + ' — 추가할 그룹을 선택하세요' : '어느 그룹에 추가할까요?') + '</span>' +
        (remain.length
          ? remain.map(function (g) {
              return '<button class="g-choice" data-ggid="' + esc(g.id) + '" data-ggcode="' + esc(it.code) + '">' + esc(g.name) + '</button>';
            }).join('')
          : '<span class="muted">모든 그룹에 이미 담겨 있습니다.</span>') + '</div>';
    }
    return '<article class="card gcard" data-code="' + esc(it.code) + '" data-name="' + esc(it.name) + '" data-market="' + esc(mlabel) + '">' +
      '<div class="gcard-top">' +
        '<span class="g-rank' + (rank <= 3 ? ' top3' : '') + '">' + rank + '</span>' +
        '<div class="card-left"><div class="c-name">' + esc(it.name) + '</div>' +
          '<div class="c-meta">' + esc(it.code) + ' · ' + esc(mlabel) + '</div></div>' +
        '<div class="card-right"><div class="c-price ' + cls + '">' + fmtMoney(it.price) + '</div>' +
          '<div class="c-chg ' + cls + '">' + ar + ' ' + signedPct(it.ratio) + '</div></div>' +
        btn +
      '</div>' +
      '<div class="gcard-foot"><span class="muted">거래량 ' + fmtVolume(it.volume) + '</span>' +
        (it.valueText ? '<span class="muted">거래대금 ' + esc(it.valueText) + '</span>' : '') + '</div>' +
      chooser +
    '</article>';
  }

  function gainerCardHtml(it, rank) { return moverCardHtml(it, rank, gainerAdding); }
  function loserCardHtml(it, rank) { return moverCardHtml(it, rank, loserAdding); }

  function moverSectionHtml(label, list, arrow, adding) {
    if (!list.length) return '';
    return '<section class="group">' +
      '<div class="group-head"><span class="group-name"><span class="g-badge">' + arrow + '</span>' + label + '</span>' +
        '<span class="group-count">' + list.length + '</span></div>' +
      '<div class="cards">' + list.map(function (it, i) { return moverCardHtml(it, i + 1, adding); }).join('') + '</div>' +
    '</section>';
  }
  function gainerSectionHtml(market, label, list) { return moverSectionHtml(label + ' 상승률 상위', list, '↑', gainerAdding); }
  function loserSectionHtml(market, label, list) { return moverSectionHtml(label + ' 하락률 상위', list, '↓', loserAdding); }

  function renderGainers() {
    var el = document.getElementById('gainersList');
    if (!el) return;
    var hasData = isUS() ? gainers.US.length > 0 : (gainers.KOSPI.length > 0 || gainers.KOSDAQ.length > 0);
    if (gainers.loading && !hasData) {
      el.innerHTML = '<div class="empty">오늘 급등주를 불러오는 중…</div>';
      return;
    }
    if (gainers.error && !hasData) {
      el.innerHTML = '<div class="empty">급등주를 불러오지 못했습니다.<br>' + esc(gainers.error.message || '') + '</div>';
      return;
    }
    if (!hasData) {
      el.innerHTML = '<div class="empty">표시할 급등주가 없습니다.</div>';
      return;
    }
    if (isUS()) {
      el.innerHTML = '<div class="gainer-note">미국 상승률 상위 · ' +
        (gainers.fetchedAt ? fmtTime(new Date(gainers.fetchedAt)) + ' 기준' : '') + ' · 항목을 누르면 상세 차트가 열립니다</div>' +
        gainerSectionHtml('US', '미국', gainers.US);
      return;
    }
    el.innerHTML = '<div class="gainer-note">네이버 금융 상승률 상위 · ETN/ETF 제외 · ' +
      (gainers.fetchedAt ? fmtTime(new Date(gainers.fetchedAt)) + ' 기준' : '') + ' · 항목을 누르면 상세 차트가 열립니다</div>' +
      gainerSectionHtml('KOSPI', '코스피', gainers.KOSPI) +
      gainerSectionHtml('KOSDAQ', '코스닥', gainers.KOSDAQ);
  }

  function onGainersClick(e) {
    var t = e.target;
    var gbtn = t.closest ? t.closest('.g-choice') : null;
    if (gbtn) {
      var gid = gbtn.getAttribute('data-ggid');
      var code = gbtn.getAttribute('data-ggcode');
      var it = findGainer(code);
      if (!it) return;
      var res = addStockToGroup(gid, { code: it.code, name: it.name });
      gainerAdding = null;
      if (res.ok) {
        toast('‘' + it.name + '’을(를) ‘' + res.group.name + '’에 추가했습니다.');
        refreshAfterAdd(it.code);
      } else {
        toast('이미 ‘' + res.group.name + '’에 있습니다.');
      }
      renderGainers();
      return;
    }
    var addBtn = t.closest ? t.closest('[data-gadd]') : null;
    if (addBtn) {
      var c = addBtn.getAttribute('data-gadd');
      gainerAdding = (gainerAdding === c) ? null : c;
      renderGainers();
      return;
    }
    var card = t.closest ? t.closest('.gcard') : null;
    if (card) {
      openDetail(card.getAttribute('data-code'), card.getAttribute('data-name'), card.getAttribute('data-market'));
    }
  }

  /* v1.6.6: 📉 오늘 급락주 렌더링 (v1.6.7 문구 변경) — 오늘 급등주와 같은 UI/UX */
  function renderLosers() {
    var el = document.getElementById('losersList');
    if (!el) return;
    var hasData = isUS() ? losers.US.length > 0 : (losers.KOSPI.length > 0 || losers.KOSDAQ.length > 0);
    if (losers.loading && !hasData) {
      el.innerHTML = '<div class="empty">오늘 급락주를 불러오는 중…</div>';
      return;
    }
    if (losers.error && !hasData) {
      el.innerHTML = '<div class="empty">급락주를 불러오지 못했습니다.<br>' + esc(losers.error.message || '') + '</div>';
      return;
    }
    if (!hasData) {
      el.innerHTML = '<div class="empty">표시할 급락주가 없습니다.</div>';
      return;
    }
    if (isUS()) {
      el.innerHTML = '<div class="gainer-note">미국 하락률 상위 · ' +
        (losers.fetchedAt ? fmtTime(new Date(losers.fetchedAt)) + ' 기준' : '') + ' · 항목을 누르면 상세 차트가 열립니다</div>' +
        loserSectionHtml('US', '미국', losers.US);
      return;
    }
    el.innerHTML = '<div class="gainer-note">네이버 금융 하락률 상위 · ETN/ETF 제외 · ' +
      (losers.fetchedAt ? fmtTime(new Date(losers.fetchedAt)) + ' 기준' : '') + ' · 항목을 누르면 상세 차트가 열립니다</div>' +
      loserSectionHtml('KOSPI', '코스피', losers.KOSPI) +
      loserSectionHtml('KOSDAQ', '코스닥', losers.KOSDAQ);
  }

  function onLosersClick(e) {
    var t = e.target;
    var gbtn = t.closest ? t.closest('.g-choice') : null;
    if (gbtn) {
      var gid = gbtn.getAttribute('data-ggid');
      var code = gbtn.getAttribute('data-ggcode');
      var it = findLoser(code);
      if (!it) return;
      var res = addStockToGroup(gid, { code: it.code, name: it.name });
      loserAdding = null;
      if (res.ok) {
        toast('‘' + it.name + '’을(를) ‘' + res.group.name + '’에 추가했습니다.');
        refreshAfterAdd(it.code);
      } else {
        toast('이미 ‘' + res.group.name + '’에 있습니다.');
      }
      renderLosers();
      return;
    }
    var addBtn = t.closest ? t.closest('[data-gadd]') : null;
    if (addBtn) {
      var c = addBtn.getAttribute('data-gadd');
      loserAdding = (loserAdding === c) ? null : c;
      renderLosers();
      return;
    }
    var card = t.closest ? t.closest('.gcard') : null;
    if (card) {
      openDetail(card.getAttribute('data-code'), card.getAttribute('data-name'), card.getAttribute('data-market'));
    }
  }

  /* ============================================================
   * 7. 기술적 지표 계산
   * ============================================================ */
  function calcSMA(arr, p) {
    var out = new Array(arr.length).fill(null);
    var sum = 0;
    for (var i = 0; i < arr.length; i++) {
      sum += arr[i];
      if (i >= p) sum -= arr[i - p];
      if (i >= p - 1) out[i] = sum / p;
    }
    return out;
  }

  function calcEMA(arr, p) {
    var out = new Array(arr.length).fill(null);
    if (!arr.length) return out;
    var k = 2 / (p + 1);
    var prev = null;
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i];
      if (v == null) { out[i] = prev; continue; }
      prev = prev == null ? v : v * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  function calcMACD(closes, fast, slow, sig) {
    var e12 = calcEMA(closes, fast);
    var e26 = calcEMA(closes, slow);
    var line = new Array(closes.length).fill(null);
    var i;
    for (i = 0; i < closes.length; i++) {
      if (e12[i] != null && e26[i] != null) line[i] = e12[i] - e26[i];
    }
    var signal = new Array(closes.length).fill(null);
    var k = 2 / (sig + 1);
    var prev = null;
    for (i = 0; i < closes.length; i++) {
      if (line[i] == null) continue;
      prev = prev == null ? line[i] : line[i] * k + prev * (1 - k);
      signal[i] = prev;
    }
    var hist = new Array(closes.length).fill(null);
    for (i = 0; i < closes.length; i++) {
      if (line[i] != null && signal[i] != null) hist[i] = line[i] - signal[i];
    }
    return { line: line, signal: signal, hist: hist };
  }

  function calcRSI(closes, p) {
    var out = new Array(closes.length).fill(null);
    if (closes.length <= p) return out;
    var gain = 0, loss = 0, i, d;
    for (i = 1; i <= p; i++) {
      d = closes[i] - closes[i - 1];
      if (d >= 0) gain += d; else loss -= d;
    }
    var ag = gain / p, al = loss / p;
    out[p] = al === 0 ? (ag === 0 ? 50 : 100) : 100 - 100 / (1 + ag / al);
    for (i = p + 1; i < closes.length; i++) {
      d = closes[i] - closes[i - 1];
      var g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      ag = (ag * (p - 1) + g) / p;
      al = (al * (p - 1) + l) / p;
      out[i] = al === 0 ? (ag === 0 ? 50 : 100) : 100 - 100 / (1 + ag / al);
    }
    return out;
  }

  function calcBB(closes, p, mult) {
    var n = closes.length;
    var mid = calcSMA(closes, p);
    var upper = new Array(n).fill(null);
    var lower = new Array(n).fill(null);
    var pctB = new Array(n).fill(null);
    var width = new Array(n).fill(null);
    for (var i = p - 1; i < n; i++) {
      if (mid[i] == null) continue;
      var s = 0;
      for (var j = i - p + 1; j <= i; j++) {
        var dd = closes[j] - mid[i];
        s += dd * dd;
      }
      var sd = Math.sqrt(s / p);
      upper[i] = mid[i] + mult * sd;
      lower[i] = mid[i] - mult * sd;
      pctB[i] = (upper[i] - lower[i]) === 0 ? 0.5 : (closes[i] - lower[i]) / (upper[i] - lower[i]);
      width[i] = mid[i] ? (upper[i] - lower[i]) / mid[i] * 100 : null;
    }
    return { mid: mid, upper: upper, lower: lower, pctB: pctB, width: width };
  }

  function calcATR(candles, p) {
    var n = candles.length;
    if (n < 2) return null;
    var start = Math.max(1, n - p);
    var sum = 0, cnt = 0;
    for (var i = start; i < n; i++) {
      var c = candles[i], pc = candles[i - 1].c;
      var tr = Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
      sum += tr;
      cnt++;
    }
    return cnt ? sum / cnt : null;
  }

  function findCross(a, b, i, lookback, dir) {
    for (var k = i; k >= Math.max(1, i - lookback + 1); k--) {
      if (a[k] == null || b[k] == null || a[k - 1] == null || b[k - 1] == null) continue;
      if (dir === 'up' && a[k - 1] <= b[k - 1] && a[k] > b[k]) return k;
      if (dir === 'down' && a[k - 1] >= b[k - 1] && a[k] < b[k]) return k;
    }
    return null;
  }

  function analyze(candles) {
    var n = candles ? candles.length : 0;
    if (n < 30) {
      return { ok: false, error: '일봉 데이터가 부족해 신호를 계산할 수 없습니다.' };
    }
    var closes = candles.map(function (c) { return c.c; });
    var vols = candles.map(function (c) { return c.v || 0; });
    var i = n - 1;
    var last = closes[i], prevClose = closes[i - 1];

    var ma5 = calcSMA(closes, 5), ma20 = calcSMA(closes, 20), ma60 = calcSMA(closes, 60);
    var ma5v = ma5[i], ma20v = ma20[i], ma60v = ma60[i];

    var rsiArr = calcRSI(closes, 14);
    var rsiV = rsiArr[i];

    var md = calcMACD(closes, 12, 26, 9);
    var macdV = md.line[i], sigV = md.signal[i], histV = md.hist[i], histPrev = md.hist[i - 1];

    var bb = calcBB(closes, 20, 2);
    var bbUpper = bb.upper[i], bbMid = bb.mid[i], bbLower = bb.lower[i], pctB = bb.pctB[i];
    var bbWidth = bb.width[i];

    var avgVol5 = null;
    if (n >= 6) {
      var vsum = 0, ok = true;
      for (var k = i - 5; k < i; k++) { if (!vols[k]) { ok = false; break; } vsum += vols[k]; }
      if (ok) avgVol5 = vsum / 5;
    }
    var volRatio = (avgVol5 && avgVol5 > 0) ? vols[i] / avgVol5 : null;

    var score = 0;
    var reasons = [];
    function add(delta, text) {
      score += delta;
      reasons.push({ delta: delta, tone: delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'neu', text: text });
    }

    /* --- 이동평균 추세 --- */
    if (ma5v != null && ma20v != null) {
      var crossUp = findCross(ma5, ma20, i, 3, 'up');
      var crossDown = findCross(ma5, ma20, i, 3, 'down');
      if (crossUp != null) add(2, '최근 3일 내 5일선이 20일선을 상향 돌파 (골든크로스)');
      else if (crossDown != null) add(-2, '최근 3일 내 5일선이 20일선을 하향 이탈 (데드크로스)');
      else if (ma5v > ma20v) add(1, '5일선(' + fmtNum(ma5v) + ')이 20일선(' + fmtNum(ma20v) + ') 위 — 단기 추세 우위');
      else add(-1, '5일선(' + fmtNum(ma5v) + ')이 20일선(' + fmtNum(ma20v) + ') 아래 — 단기 약세');
    }
    if (ma20v != null && ma60v != null) {
      if (ma20v > ma60v) add(1, '20일선이 60일선 위 — 중기 상승 추세');
      else add(-1, '20일선이 60일선 아래 — 중기 하락 추세');
    }
    if (ma20v != null) {
      if (last > ma20v) add(1, '현재가가 20일선 위에서 거래');
      else add(-1, '현재가가 20일선 아래에서 거래');
    }

    /* --- RSI --- */
    var rsiTag = '—', rsiTone = 'neutral';
    if (rsiV != null) {
      if (rsiV >= 70) { add(-2, 'RSI ' + rsiV.toFixed(1) + ' — 과매수 구간 (조정 부담)'); rsiTag = '과매수'; rsiTone = 'neg'; }
      else if (rsiV <= 30) { add(2, 'RSI ' + rsiV.toFixed(1) + ' — 과매도 구간 (기술적 반등 가능성)'); rsiTag = '과매도'; rsiTone = 'pos'; }
      else if (rsiV >= 55) { add(0, 'RSI ' + rsiV.toFixed(1) + ' — 강세 모멘텀 구간'); rsiTag = '강세'; rsiTone = 'neutral'; }
      else if (rsiV <= 45) { add(1, 'RSI ' + rsiV.toFixed(1) + ' — 약세 구간 (반등 여지)'); rsiTag = '약세'; rsiTone = 'neutral'; }
      else { add(0, 'RSI ' + rsiV.toFixed(1) + ' — 중립 구간'); rsiTag = '중립'; rsiTone = 'neutral'; }
    }

    /* --- MACD --- */
    var macdTag = '—', macdTone = 'neutral';
    if (macdV != null && sigV != null) {
      var mUp = findCross(md.line, md.signal, i, 2, 'up');
      var mDown = findCross(md.line, md.signal, i, 2, 'down');
      if (mUp != null) add(2, 'MACD가 최근 2일 내 신호선을 상향 돌파 (매수 신호)');
      else if (mDown != null) add(-2, 'MACD가 최근 2일 내 신호선을 하향 이탈 (매도 신호)');
      else if (macdV > sigV) add(1, 'MACD(' + macdV.toFixed(0) + ')가 신호선 위');
      else add(-1, 'MACD(' + macdV.toFixed(0) + ')가 신호선 아래');
      if (mUp == null && mDown == null && histV != null && histPrev != null) {
        if (histV > histPrev) add(1, 'MACD 히스토그램 확대 (상승 모멘텀 강화)');
        else if (histV < histPrev) add(-1, 'MACD 히스토그램 축소 (상승 모멘텀 약화)');
      }
      if (macdV > sigV) { macdTag = '매수 우위'; macdTone = 'pos'; }
      else { macdTag = '매도 우위'; macdTone = 'neg'; }
    }

    /* --- 볼린저밴드 --- */
    var bbTag = '—', bbTone = 'neutral';
    if (bbLower != null && bbUpper != null && pctB != null) {
      if (last <= bbLower) { add(1, '볼린저밴드 하단 이하 — 과매도 구간'); bbTag = '하단 이탈'; bbTone = 'pos'; }
      else if (last >= bbUpper) { add(-1, '볼린저밴드 상단 이상 — 과열 구간'); bbTag = '상단 돌파'; bbTone = 'neg'; }
      else if (pctB < 0.2) { bbTag = '하단 근접'; bbTone = 'pos'; add(0, '볼린저밴드 하단 근접 (%B ' + (pctB * 100).toFixed(0) + '%)'); }
      else if (pctB > 0.8) { bbTag = '상단 근접'; bbTone = 'neg'; add(0, '볼린저밴드 상단 근접 (%B ' + (pctB * 100).toFixed(0) + '%)'); }
      else { bbTag = '밴드 내부'; bbTone = 'neutral'; add(0, '볼린저밴드 내부 (%B ' + (pctB * 100).toFixed(0) + '%)'); }
    }

    /* --- 거래량 --- */
    var volTag = '—', volTone = 'neutral';
    if (volRatio != null) {
      if (volRatio >= 2) {
        if (last > prevClose) { add(1, '거래량이 5일 평균 대비 ' + volRatio.toFixed(1) + '배 급증 + 상승'); volTag = '급증'; volTone = 'pos'; }
        else { add(-1, '거래량이 5일 평균 대비 ' + volRatio.toFixed(1) + '배 급증 + 하락'); volTag = '급증'; volTone = 'neg'; }
      } else if (volRatio >= 1.5) { add(0, '거래량이 5일 평균 대비 ' + volRatio.toFixed(2) + '배 (활발)'); volTag = '활발'; volTone = 'neutral'; }
      else if (volRatio <= 0.6) { add(0, '거래량이 5일 평균 대비 ' + volRatio.toFixed(2) + '배 (한산)'); volTag = '한산'; volTone = 'neutral'; }
      else { add(0, '거래량이 5일 평균 대비 ' + volRatio.toFixed(2) + '배'); volTag = '보통'; volTone = 'neutral'; }
    }

    var maLayout = '혼조', maTone = 'neutral';
    if (ma5v != null && ma20v != null && ma60v != null) {
      if (ma5v > ma20v && ma20v > ma60v) { maLayout = '정배열'; maTone = 'pos'; }
      else if (ma5v < ma20v && ma20v < ma60v) { maLayout = '역배열'; maTone = 'neg'; }
    }

    var verdict, vclass;
    if (score >= 3) { verdict = '매수 우위'; vclass = 'buy'; }
    else if (score <= -3) { verdict = '매도 우위'; vclass = 'sell'; }
    else { verdict = '중립'; vclass = 'neutral'; }

    var scored = reasons.filter(function (r) { return r.delta !== 0; })
      .sort(function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta); });
    var neutral = reasons.filter(function (r) { return r.delta === 0; });

    return {
      ok: true,
      score: score, verdict: verdict, vclass: vclass,
      reasons: scored.concat(neutral),
      lastDate: candles[i].t, lastClose: last,
      indicators: {
        ma5: ma5v, ma20: ma20v, ma60: ma60v, maLayout: maLayout, maTone: maTone,
        rsi: rsiV, rsiTag: rsiTag, rsiTone: rsiTone,
        macd: macdV, macdSignal: sigV, macdHist: histV, macdTag: macdTag, macdTone: macdTone,
        bbUpper: bbUpper, bbMid: bbMid, bbLower: bbLower, pctB: pctB, bbWidth: bbWidth, bbTag: bbTag, bbTone: bbTone,
        volume: vols[i], avgVol5: avgVol5, volRatio: volRatio, volTag: volTag, volTone: volTone
      }
    };
  }

  /* ============================================================
   * 7-2. 지지선·저항선 / 매수·매도 타점 계산
   * ============================================================ */
  function clusterLevels(list) {
    list.sort(function (a, b) { return a.price - b.price; });
    var out = [];
    list.forEach(function (lv) {
      var last = out[out.length - 1];
      if (last && Math.abs(lv.price - last.price) / last.price < 0.015) {
        last.price = (last.price * last.count + lv.price) / (last.count + 1);
        last.count++;
        last.sources.push(lv.source);
      } else {
        out.push({ price: lv.price, count: 1, sources: [lv.source] });
      }
    });
    return out;
  }

  function computeLevels(candles, ind) {
    var n = candles ? candles.length : 0;
    if (n < 30 || !ind) return null;
    var P = candles[n - 1].c;
    var atr = calcATR(candles, 14);
    if (!atr || atr <= 0) atr = P * 0.02;

    var i, low20 = Infinity, high20 = -Infinity, low60 = Infinity, high60 = -Infinity;
    for (i = Math.max(0, n - 20); i < n; i++) {
      if (candles[i].l < low20) low20 = candles[i].l;
      if (candles[i].h > high20) high20 = candles[i].h;
    }
    for (i = Math.max(0, n - 60); i < n; i++) {
      if (candles[i].l < low60) low60 = candles[i].l;
      if (candles[i].h > high60) high60 = candles[i].h;
    }

    var lows = [], highs = [];
    function push(arr, price, source) {
      if (price != null && isFinite(price)) arr.push({ price: price, source: source });
    }
    push(lows, low20, '최근 20일 저점');
    push(lows, low60, '최근 60일 저점');
    push(lows, ind.ma20, '20일 이동평균선');
    push(lows, ind.ma60, '60일 이동평균선');
    push(lows, ind.bbLower, '볼린저밴드 하단');
    push(highs, high20, '최근 20일 고점');
    push(highs, high60, '최근 60일 고점');
    push(highs, ind.ma20, '20일 이동평균선');
    push(highs, ind.ma60, '60일 이동평균선');
    push(highs, ind.bbUpper, '볼린저밴드 상단');

    var sups = clusterLevels(lows.filter(function (x) { return x.price < P * 0.997; }))
      .sort(function (a, b) { return b.price - a.price; });
    var ress = clusterLevels(highs.filter(function (x) { return x.price > P * 1.003; }))
      .sort(function (a, b) { return a.price - b.price; });

    function mk(price, sources, isAtr) { return { price: price, sources: sources, isAtr: !!isAtr }; }

    var sup1, sup2, res1, res2;
    if (sups[0]) sup1 = mk(sups[0].price, sups[0].sources);
    else sup1 = mk(P - 1.0 * atr, ['ATR 기반 낙폭 추정'], true);
    if (sups[1]) sup2 = mk(sups[1].price, sups[1].sources);
    else sup2 = mk(sup1.price - 1.5 * atr, ['ATR 기반 2차 지지 추정'], true);
    if (sup2.price >= sup1.price * 0.99) sup2.price = sup1.price * 0.975;

    if (ress[0]) res1 = mk(ress[0].price, ress[0].sources);
    else res1 = mk(P + 1.0 * atr, ['ATR 기반 상승 여력 추정'], true);
    if (ress[1]) res2 = mk(ress[1].price, ress[1].sources);
    else res2 = mk(res1.price + 1.5 * atr, ['ATR 기반 2차 저항 추정'], true);
    if (res2.price <= res1.price * 1.01) res2.price = res1.price * 1.025;

    // 손절 기준: 1차 지지선 이탈(-1%) vs ATR 2배 하방 중 현재가에 더 가까운 쪽
    var stopBySup = sup1.price * 0.99;
    var stopByAtr = P - 2 * atr;
    var useSup = stopBySup >= stopByAtr;
    var stopPrice = useSup ? stopBySup : stopByAtr;
    if (stopPrice >= P * 0.995) stopPrice = P - 1.0 * atr;
    if (stopPrice >= sup1.price) stopPrice = sup1.price * 0.98;
    var stopSrc = useSup
      ? ['1차 지지선(' + fmtMoney(sup1.price) + ') 이탈 시', '지지선 -1% 기준']
      : ['ATR(14일) 2배 하방', '현재가 - ' + fmtMoney(2 * atr) + ' 기준'];

    var buy1 = sup1, buy2 = sup2, sell1 = res1, sell2 = res2;

    var distToSup1 = (P - sup1.price) / P * 100;
    var distToRes1 = (res1.price - P) / P * 100;
    var nearSup = distToSup1 <= 1.5;
    var oversoldRsi = (ind.rsi != null && ind.rsi <= 35);
    var oversoldBb = (ind.pctB != null && ind.pctB <= 0.15);
    var nowBuy = nearSup || oversoldRsi || oversoldBb;
    var nowText;
    if (nowBuy) {
      var why = [];
      if (nearSup) why.push('현재가가 1차 매수 타점(1차 지지선 ' + fmtMoney(sup1.price) + ')까지 ' + distToSup1.toFixed(1) + '% 남은 상태');
      if (oversoldRsi) why.push('RSI ' + ind.rsi.toFixed(1) + '로 과매도에 근접');
      if (oversoldBb) why.push('볼린저밴드 하단 근접(%B ' + (ind.pctB * 100).toFixed(0) + '%)');
      nowText = '현재 구간 매수 고려: ' + why.join(' · ') + ' → 분할 매수 고려가 가능한 자리입니다.';
    } else {
      nowText = '현재가는 1차 매수 타점(' + fmtMoney(buy1.price) + ')보다 ' +
        ((P - buy1.price) / buy1.price * 100).toFixed(1) + '% 높아, 조정을 기다리는 구간입니다.';
    }

    var range = Math.max(1e-9, res1.price - sup1.price);
    var posRatio = Math.max(0, Math.min(1, (P - sup1.price) / range));
    var positionText, positionTone;
    if (distToRes1 <= 1.0) {
      positionText = '1차 저항선(' + fmtMoney(res1.price) + ')에 ' + distToRes1.toFixed(1) + '% 이내로 붙어 돌파를 시도하는 구간입니다. 돌파 시 2차 저항선(' + fmtMoney(res2.price) + ')까지 열려 있습니다.';
      positionTone = 'res';
    } else if (nearSup) {
      positionText = '1차 지지선(' + fmtMoney(sup1.price) + ')까지 ' + distToSup1.toFixed(1) + '% 남은 눌림목 구간입니다. 지지가 확인되면 분할 매수 고려 구간입니다.';
      positionTone = 'sup';
    } else if (posRatio >= 0.7) {
      positionText = '저항선에 가까운 상단 구간(지지선 대비 ' + (posRatio * 100).toFixed(0) + '% 위치)입니다. 추격 매수는 주의가 필요한 자리입니다.';
      positionTone = 'res';
    } else if (posRatio <= 0.3) {
      positionText = '지지선에 가까운 하단 구간(지지선 대비 ' + (posRatio * 100).toFixed(0) + '% 위치)입니다. 눌림목 분할 매수 고려 구간입니다.';
      positionTone = 'sup';
    } else {
      positionText = '1차 지지선과 1차 저항선 사이 중간 구간(지지선 대비 ' + (posRatio * 100).toFixed(0) + '% 위치)입니다. 방향성 확인을 기다리는 자리입니다.';
      positionTone = '';
    }

    var rr = (P - stopPrice) > 1e-9 ? (sell1.price - P) / (P - stopPrice) : null;

    return {
      price: P, atr: atr, atrPct: atr / P * 100,
      supports: [
        { price: sup1.price, sources: sup1.sources, isAtr: sup1.isAtr, distPct: (sup1.price - P) / P * 100 },
        { price: sup2.price, sources: sup2.sources, isAtr: sup2.isAtr, distPct: (sup2.price - P) / P * 100 }
      ],
      resistances: [
        { price: res1.price, sources: res1.sources, isAtr: res1.isAtr, distPct: (res1.price - P) / P * 100 },
        { price: res2.price, sources: res2.sources, isAtr: res2.isAtr, distPct: (res2.price - P) / P * 100 }
      ],
      buy: { t1: buy1, t2: buy2, now: nowBuy, nowText: nowText },
      sell: { t1: sell1, t2: sell2, stop: { price: stopPrice, sources: stopSrc } },
      rr: rr, posRatio: posRatio, positionText: positionText, positionTone: positionTone,
      distToSup1: distToSup1, distToRes1: distToRes1
    };
  }

  function getLevelsFor(code) {
    var e = dailyCache[code];
    if (!e || !e.analysis || !e.analysis.ok) return null;
    return computeLevels(e.candles, e.analysis.indicators);
  }

  /* ============================================================
   * 8. 목록 화면 (관심 종목)
   * ============================================================ */
  function signalBadgeHtml(code) {
    var e = dailyCache[code];
    if (e && e.analysis) {
      if (e.analysis.ok) {
        var a = e.analysis;
        return '<span class="sig-badge ' + a.vclass + '">' + a.verdict + ' <b>' + (a.score > 0 ? '+' : '') + a.score + '</b></span>';
      }
      return '<span class="sig-badge loading">신호 계산 불가</span>';
    }
    if (dailyError[code]) return '<span class="sig-badge loading">신호 분석 실패</span>';
    return '<span class="sig-badge loading">신호 분석 중…</span>';
  }

  function levelsSummaryHtml(code) {
    var lv = getLevelsFor(code);
    if (!lv) return '';
    return '<span class="c-levels">매수 <b class="lv-b">' + fmtNum(lv.buy.t1.price) + '</b> · 매도 <b class="lv-s">' + fmtNum(lv.sell.t1.price) + '</b></span>';
  }

  function cardHtml(s, gid) {
    return '<article class="card" data-code="' + s.code + '">' +
      '<div class="card-top">' +
        '<div class="card-left"><div class="c-name">' + esc(s.name || s.code) + '</div>' +
          '<div class="c-meta">' + s.code + '</div></div>' +
        '<div class="card-right"><div class="c-price flat">—</div><div class="c-chg flat"></div></div>' +
      '</div>' +
      '<div class="card-foot">' +
        '<div class="c-sig">' + signalBadgeHtml(s.code) + levelsSummaryHtml(s.code) + '</div>' +
        '<button class="del-btn" data-del="' + s.code + '"' + (gid ? ' data-delgroup="' + esc(gid) + '"' : '') + ' aria-label="' + esc((s.name || s.code)) + ' 삭제">✕</button>' +
      '</div>' +
    '</article>';
  }

  function renderList() {
    var el = document.getElementById('stockList');
    var html = '';
    watchlist.groups.forEach(function (g) {
      if (g.id === 'mine') {
        html += '<section class="group mine" data-group="mine">' +
          '<div class="group-head"><span class="group-name"><span class="g-badge mine">MY</span>나의 관심 종목</span>' +
            '<span class="group-count">' + g.stocks.length + '종목</span></div>' +
          (g.stocks.length
            ? '<div class="cards">' + g.stocks.map(function (s) { return cardHtml(s, 'mine'); }).join('') + '</div>'
            : '<div class="mine-empty"><div class="mine-empty-txt">검색에서 종목을 추가하면 여기에 모여요.</div>' +
              '<button class="mine-search-btn" data-goto-search="1">🔍 종목 검색하러 가기</button></div>') +
        '</section>';
        return;
      }
      // 나의 관심 종목을 제외한 모든 카테고리(초기 카테고리 · 사용자 생성 · 테마)는 동일하게 다룬다.
      var isTheme = isThemeGroup(g);
      html += '<section class="group' + (isTheme ? ' theme-group' : ' user-group') + '" data-group="' + esc(g.id) + '">' +
        '<div class="group-head"><span class="group-name"><span class="g-badge' + (isTheme ? ' theme' : ' user') + '">' + (isTheme ? '테마' : '📁') + '</span>' + esc(g.name) + '</span>' +
          '<span class="group-count">' + g.stocks.length + '종목</span>' +
          '<button class="g-del" data-gdel="' + esc(g.id) + '" aria-label="' + esc(g.name) + ' 카테고리 삭제">카테고리 삭제</button>' +
        '</div>' +
        (g.stocks.length
          ? '<div class="cards">' + g.stocks.map(function (s) { return cardHtml(s, g.id); }).join('') + '</div>'
          : '<div class="mine-empty"><div class="mine-empty-txt">‘' + esc(g.name) + '’에 담긴 종목이 아직 없어요.<br>종목 검색 · 오늘 급등주 · 종목 상세에서 ‘' + esc(g.name) + '’을(를) 선택해 담아 보세요.</div>' +
            '<button class="mine-search-btn" data-goto-search="1">🔍 종목 찾아 담기</button></div>') +
      '</section>';
    });
    // v1.6.6: 첫 설치(관심 종목 카테고리가 비어 있는 상태)에는 깔끔한 빈 상태 안내를 보여 준다.
    if (!watchlist.groups.some(function (g) { return g.id !== 'mine'; })) {
      html += '<div class="cat-empty-guide">' +
        '<div class="cat-empty-title">📁 아직 관심 종목 카테고리가 없어요</div>' +
        '<div class="cat-empty-txt">위의 <b>＋ 새 카테고리</b>로 원하는 주제를 직접 만들거나,<br><b>🔍 종목 검색</b>에서 종목을 찾아 담아 보세요.<br>담은 종목은 위의 <b>나의 관심 종목</b>에 모여요.</div>' +
      '</div>';
    }
    el.innerHTML = html;
  }

  function askDeleteGroup(gid) {
    var g = findGroup(gid);
    if (!g) return;
    if (g.id === 'mine') return;
    confirmDialog('‘' + g.name + '’ 카테고리(' + g.stocks.length + '종목)를 삭제할까요?', '삭제').then(function (ok) {
      if (!ok) return;
      watchlist.groups = watchlist.groups.filter(function (x) { return x.id !== gid; });
      saveWatchlist();
      afterWatchlistChange();
      toast('‘' + g.name + '’ 카테고리를 삭제했습니다.');
    });
  }

  function updateListQuotes() {
    var cards = document.querySelectorAll('#stockList .card');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var code = card.getAttribute('data-code');
      var q = quotes[code];
      var pr = card.querySelector('.c-price');
      var ch = card.querySelector('.c-chg');
      var meta = card.querySelector('.c-meta');
      if (!q) {
        pr.textContent = '시세 없음';
        pr.className = 'c-price flat';
        ch.textContent = '';
        ch.className = 'c-chg flat';
        continue;
      }
      pr.textContent = fmtMoney(q.price);
      pr.className = 'c-price ' + dirClass(q);
      ch.textContent = arrow(q) + ' ' + fmtChangeMoney(q.change) + ' (' + signedPct(q.ratio) + ')';
      ch.className = 'c-chg ' + dirClass(q);
      if (meta) meta.textContent = code + ' · ' + (q.marketName || '');
    }
  }

  function cardSignalHtml(code) {
    return signalBadgeHtml(code) + levelsSummaryHtml(code);
  }

  function updateCardSignal(code) {
    var cards = document.querySelectorAll('#stockList .card');
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-code') !== code) continue;
      var holder = cards[i].querySelector('.c-sig');
      if (holder) holder.innerHTML = cardSignalHtml(code);
    }
  }

  function updateAllSignals() {
    var cards = document.querySelectorAll('#stockList .card');
    for (var i = 0; i < cards.length; i++) {
      var code = cards[i].getAttribute('data-code');
      var holder = cards[i].querySelector('.c-sig');
      if (holder) holder.innerHTML = cardSignalHtml(code);
    }
  }

  function updateHeaderStatus(nowMs) {
    var chip = document.getElementById('marketChip');
    var txt = document.getElementById('marketChipText');
    var upd = document.getElementById('updatedAt');
    var all = Object.keys(quotes).map(function (k) { return quotes[k]; });
    if (!all.length) {
      chip.className = 'chip ' + (quoteError ? 'chip-closed' : 'chip-wait');
      txt.textContent = quoteError ? '시세 불러오기 실패' : '시세 확인 중';
    } else {
      var n = all.length;
      var open = 0, pre = 0, after = 0, close = 0;
      all.forEach(function (q) {
        var ms = (q.marketStatus || '').toUpperCase();
        var ovs = (q.overStatus || '').toUpperCase();
        var sess = q.session || '';
        var ovsess = String(q.overSession || '').toUpperCase();
        // 🕗 v2.1.8: 국내는 marketStatus OPEN 이어도 정규장이 실제로 진행 중인지(krLive)로 장중으로 센다
        //           (시간외 단일가 중 · 장 마감 후 · 주말이면 OPEN 이라도 장중이 아니다)
        var krLive = currentMarket === 'US' ? true : isKrRegularLive(q, nowMs);
        if (ms === 'OPEN' || (sess === 'regularMarket' && ms !== 'CLOSE')) {
          if (krLive) open++;
          else if (ovs === 'OPEN' && (sess === 'preMarket' || ovsess === 'PRE_MARKET')) pre++;
          else if (ovs === 'OPEN' && (sess === 'afterMarket' && ovs === 'OPEN' || ovsess === 'AFTER_MARKET')) after++;
          else close++;
        }
        else if (sess === 'preMarket' && ovs === 'OPEN') pre++;
        else if (sess === 'afterMarket' && ovs === 'OPEN') after++;
        else if (ms === 'CLOSE') close++;
      });
      if (open >= n / 2) { chip.className = 'chip chip-open'; txt.textContent = '장중'; }
      else if (pre >= n / 2) { chip.className = 'chip chip-closed'; txt.textContent = '장 시작 전'; }
      else if (after >= n / 2) { chip.className = 'chip chip-after'; txt.textContent = '장 마감 · 시간외'; }
      else if (close > 0) { chip.className = 'chip chip-closed'; txt.textContent = isMarketWeekend(currentMarket, nowMs) ? '휴장' : '장 마감'; }
      else { chip.className = 'chip chip-closed'; txt.textContent = '장 상태 확인 중'; }
    }
    upd.textContent = lastQuoteAt ? (fmtTime(new Date(lastQuoteAt)) + ' 갱신' + (quoteError ? ' · 오류' : '')) : '';
  }

  function manualRefreshList() {
    var btn = document.getElementById('btnRefresh');
    if (btn.classList.contains('spinning')) return;
    btn.classList.add('spinning');
    var started = Date.now();
    refreshIndices();
    refreshNews(true);
    loadHotThemes(true);   // v1.6.6: 주목받는 테마도 새로고침
    refreshQuotes()
      .then(function () { return ensureAllDaily(true); })
      .then(function () {
        renderList();
        updateListQuotes();
        updateAllSignals();
      })
      .then(function () {
        var wait = Math.max(0, 600 - (Date.now() - started));
        setTimeout(function () { btn.classList.remove('spinning'); }, wait);
      }, function () { btn.classList.remove('spinning'); });
  }

  function onRefreshClick() {
    refreshIndices();
    loadPicks(true);
    refreshPaperQuotesIfHeld(true); // 어느 탭에 있든 메인 모의투자 현황 카드도 최신 시세로
    if (activeTab === 'gainers') {
      var btn = document.getElementById('btnRefresh');
      if (btn.classList.contains('spinning')) return;
      btn.classList.add('spinning');
      refreshNews(true);
      loadGainers(true).then(function () {
        setTimeout(function () { btn.classList.remove('spinning'); }, 400);
      });
    } else if (activeTab === 'losers') {
      var btnL = document.getElementById('btnRefresh');
      if (btnL.classList.contains('spinning')) return;
      btnL.classList.add('spinning');
      refreshNews(true);
      loadLosers(true).then(function () {
        setTimeout(function () { btnL.classList.remove('spinning'); }, 400);
      });
    } else if (activeTab === 'search') {
      refreshNews(true);
      var q = document.getElementById('searchInput').value.trim();
      if (q) doSearch(q);
      else toast('검색어를 입력해 주세요.');
    } else if (activeTab === 'paper') {
      fetchUsdKrw(true);
      refreshPaperQuotes();
      renderPaper();
    } else {
      manualRefreshList();
    }
  }

  /* ============================================================
   * 9. 종목 · 테마 검색 탭
   * ============================================================ */
  function loadThemeCatalog() {
    if (themeCatalog.promise) return themeCatalog.promise;
    if (themeCatalog.fetchedAt && (Date.now() - themeCatalog.fetchedAt) < THEME_TTL_MS && themeCatalog.list.length) {
      return Promise.resolve(themeCatalog.list);
    }
    var pages = [1, 2, 3];
    themeCatalog.promise = Promise.all(pages.map(function (p) {
      var url = 'https://m.stock.naver.com/api/stocks/theme?page=' + p + '&pageSize=100';
      return nativeFetch(url).then(function (t) { return JSON.parse(t); }, function () { return { groups: [] }; });
    })).then(function (res) {
      var map = {};
      res.forEach(function (j) {
        (j.groups || []).forEach(function (g) {
          if (g && g.no != null && g.name) {
            map[String(g.no)] = {
              no: String(g.no), name: String(g.name),
              totalCount: num(g.totalCount) || 0,
              changeRate: num(g.changeRate)
            };
          }
        });
      });
      themeCatalog.list = Object.keys(map).map(function (k) { return map[k]; });
      themeCatalog.fetchedAt = Date.now();
      themeCatalog.promise = null;
      return themeCatalog.list;
    }, function () { themeCatalog.promise = null; return []; });
    return themeCatalog.promise;
  }

  /* ---------- v1.6.6: 주목받는 테마 ---------- */
  function hotThemeUrl(sort) {
    var cfg = HOT_THEME_SORTS[sort] || HOT_THEME_SORTS.up;
    return HOT_THEME_ENDPOINT + '?sortType=' + cfg.sortType + '&sortDirection=' + cfg.sortDirection + '&size=' + HOT_THEME_SIZE;
  }

  function parseHotThemeItems(json) {
    var raw = (json && Array.isArray(json.items)) ? json.items : [];
    var out = [];
    raw.forEach(function (it) {
      if (!it) return;
      var no = (it.code != null) ? String(it.code) : ((it.no != null) ? String(it.no) : '');
      if (!no || !it.name) return;
      out.push({
        no: no,
        name: String(it.name),
        changeRate: num(it.changeRate),
        totalTradingVolume: num(it.totalTradingVolume),
        totalTradingValue: num(it.totalTradingValue),
        totalMarketCap: num(it.totalMarketCap)
      });
    });
    return out;
  }

  function sortHotThemeItems(items, sort) {
    var arr = (items || []).slice();
    if (sort === 'down') {
      arr.sort(function (a, b) {
        var av = (a.changeRate == null) ? 9e99 : a.changeRate;
        var bv = (b.changeRate == null) ? 9e99 : b.changeRate;
        return av - bv;
      });
    } else if (sort === 'volume') {
      arr.sort(function (a, b) { return (b.totalTradingVolume || 0) - (a.totalTradingVolume || 0); });
    } else {
      arr.sort(function (a, b) {
        var av = (a.changeRate == null) ? -9e99 : a.changeRate;
        var bv = (b.changeRate == null) ? -9e99 : b.changeRate;
        return bv - av;
      });
    }
    return arr.slice(0, HOT_THEME_SIZE);
  }

  function fmtKrwBig(v) {
    if (v == null || !isFinite(v)) return '—';
    if (v >= 1e12) {
      var t = (v / 1e12).toFixed(2);
      if (t.indexOf('.') >= 0) t = t.replace(/0+$/, '').replace(/\.$/, '');
      return t + '조원';
    }
    if (v >= 1e8) return fmtNum(Math.round(v / 1e8)) + '억원';
    if (v >= 1e4) return fmtNum(Math.round(v / 1e4)) + '만원';
    return fmtNum(v) + '원';
  }

  function syncHotThemePills() {
    var keys = [['up', 'btnHotThemeUp'], ['down', 'btnHotThemeDown'], ['volume', 'btnHotThemeVolume']];
    keys.forEach(function (k) {
      var el = document.getElementById(k[1]);
      if (!el) return;
      var on = hotTheme.sort === k[0];
      el.classList.toggle('active', on);
      el.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function renderHotThemes() {
    var card = document.getElementById('hotThemeCard');
    if (!card) return;
    // v1.6.6: 한국 주식(네이버 테마 랭킹)과 미국 주식(대표 US 테마 · 실시간 시세 계산) 모두 표시
    card.classList.remove('hidden');
    syncHotThemePills();
    var listEl = document.getElementById('hotThemeList');
    var updEl = document.getElementById('hotThemeUpdated');
    if (updEl) {
      if (hotTheme.error && !hotTheme.items.length) updEl.textContent = '오류';
      else if (hotTheme.status === 'loading' && !hotTheme.items.length) updEl.textContent = '불러오는 중…';
      else if (hotTheme.fetchedAt) updEl.textContent = fmtTime(new Date(hotTheme.fetchedAt)) + ' 갱신';
      else updEl.textContent = '';
    }
    if (!listEl) return;
    if (!hotTheme.items.length) {
      if (hotTheme.status === 'error') {
        listEl.innerHTML = '<div class="ht-empty">테마 순위를 불러오지 못했습니다.<br>' +
          '<button type="button" class="ht-retry-btn" data-ht-retry="1">다시 불러오기</button></div>';
      } else if (hotTheme.status === 'loading') {
        listEl.innerHTML = '<div class="ht-empty">주목받는 테마를 불러오는 중…</div>';
      } else {
        listEl.innerHTML = '<div class="ht-empty">표시할 테마가 없습니다.</div>';
      }
      return;
    }
    var html = '';
    hotTheme.items.forEach(function (t, i) {
      var r = t.changeRate;
      var cls = (r == null) ? 'flat' : (r > 0 ? 'up' : (r < 0 ? 'down' : 'flat'));
      var meta = '';
      if (hotTheme.sort === 'volume') {
        meta = '<span class="ht-meta">' + (isUS() ? '합산 거래량 ' : '거래량 ') + esc(fmtVolume(t.totalTradingVolume)) +
          (t.totalTradingValue != null ? ' · 거래대금 ' + esc(fmtKrwBig(t.totalTradingValue)) : '') + '</span>';
      }
      html += '<button type="button" class="ht-row" data-ht-no="' + esc(t.no) + '" data-ht-name="' + esc(t.name) + '" aria-label="' + esc(t.name) + ' 관련주 보기">' +
        '<span class="ht-rank">' + (i + 1) + '</span>' +
        '<span class="ht-main"><span class="ht-name">' + esc(t.name) + '</span>' + meta + '</span>' +
        '<span class="ht-chg ' + cls + '">' + (r == null ? '—' : signedPct(r)) + '</span>' +
      '</button>';
    });
    listEl.innerHTML = html;
  }

  function failHotTheme(sort, msg) {
    delete hotTheme.promises[sort];
    if (hotTheme.sort === sort) {
      hotTheme.status = 'error';
      hotTheme.error = msg || '테마 순위를 불러오지 못했습니다.';
      hotTheme.items = [];
      renderHotThemes();
    }
    return [];
  }

  function rankUsHotThemes(sort) {
    return sortHotThemeItems(usHotTheme.themes, sort || hotTheme.sort);
  }

  function loadUsHotThemes(force) {
    if (usHotTheme.promise) return usHotTheme.promise;
    if (!force && usHotTheme.themes.length && (Date.now() - usHotTheme.fetchedAt) < HOT_THEME_TTL_MS) {
      hotTheme.items = rankUsHotThemes(hotTheme.sort);
      hotTheme.status = 'ready';
      hotTheme.error = null;
      hotTheme.fetchedAt = usHotTheme.fetchedAt;
      renderHotThemes();
      return Promise.resolve(hotTheme.items);
    }
    var epoch = stateEpoch;
    var market = currentMarket;
    usHotTheme.status = 'loading';
    usHotTheme.error = null;
    hotTheme.items = [];
    hotTheme.status = 'loading';
    hotTheme.error = null;
    renderHotThemes();
    fetchUsdKrw(false);   // 원화 환산 병기용 현재 환율
    var codes = [];
    US_HOT_THEMES.forEach(function (th) {
      (th.codes || []).forEach(function (c) { if (codes.indexOf(c) < 0) codes.push(c); });
    });
    var chunks = [];
    for (var i = 0; i < codes.length; i += 60) chunks.push(codes.slice(i, i + 60));
    usHotTheme.promise = Promise.all(chunks.map(function (ch) {
      return fetchQuotesRaw(ch, 'US').then(function (m) { return m; }, function () { return {}; });
    })).then(function (maps) {
      usHotTheme.promise = null;
      if (epoch !== stateEpoch || market !== currentMarket || currentMarket !== 'US') return [];
      var qmap = {};
      maps.forEach(function (m) { Object.keys(m).forEach(function (k) { qmap[k] = m[k]; }); });
      var list = [];
      US_HOT_THEMES.forEach(function (th) {
        var stocks = [], sum = 0, cnt = 0, vol = 0;
        (th.codes || []).forEach(function (code) {
          var q = qmap[code];
          if (!q || q.price == null) return;
          stocks.push({
            code: code, name: q.name || code, price: q.price, ratio: q.ratio,
            dir: q.dir, marketName: q.marketName || '', volume: q.volume
          });
          if (q.ratio != null) { sum += q.ratio; cnt++; }
          if (q.volume != null) vol += q.volume;
        });
        if (!stocks.length) return;
        list.push({
          no: th.id, name: th.name,
          changeRate: cnt ? Math.round((sum / cnt) * 100) / 100 : null,
          totalTradingVolume: vol,
          totalTradingValue: null,
          totalMarketCap: null,
          stocks: stocks
        });
      });
      if (!list.length) {
        usHotTheme.status = 'error';
        usHotTheme.error = '미국 테마 시세를 불러오지 못했습니다.';
        hotTheme.items = [];
        hotTheme.status = 'error';
        hotTheme.error = usHotTheme.error;
        renderHotThemes();
        return [];
      }
      usHotTheme.themes = list;
      usHotTheme.fetchedAt = Date.now();
      usHotTheme.status = 'ready';
      usHotTheme.error = null;
      if (currentMarket === 'US') {
        hotTheme.items = rankUsHotThemes(hotTheme.sort);
        hotTheme.status = 'ready';
        hotTheme.error = null;
        hotTheme.fetchedAt = usHotTheme.fetchedAt;
      }
      renderHotThemes();
      return hotTheme.items;
    });
    return usHotTheme.promise;
  }

  function loadHotThemes(force, sort) {
    sort = sort || hotTheme.sort || 'up';
    if (isUS()) return loadUsHotThemes(force);
    var c = hotTheme.cache[sort];
    if (!force && c && c.items && c.items.length && (Date.now() - c.at) < HOT_THEME_TTL_MS) {
      if (hotTheme.sort === sort) {
        hotTheme.items = c.items.slice();
        hotTheme.status = 'ready';
        hotTheme.error = null;
        hotTheme.fetchedAt = c.at;
        renderHotThemes();
      }
      return Promise.resolve(c.items);
    }
    if (hotTheme.promises[sort]) return hotTheme.promises[sort];
    if (hotTheme.sort === sort) {
      if (!hotTheme.items.length) hotTheme.status = 'loading';
      hotTheme.error = null;
      renderHotThemes();
    }
    var p = nativeFetch(hotThemeUrl(sort)).then(function (text) {
      var items = [];
      try { items = sortHotThemeItems(parseHotThemeItems(JSON.parse(text)), sort); } catch (e) { items = []; }
      if (!items.length) return failHotTheme(sort, '테마 목록이 비어 있습니다.');
      delete hotTheme.promises[sort];
      var at = Date.now();
      hotTheme.cache[sort] = { items: items, at: at };
      if (hotTheme.sort === sort) {
        hotTheme.items = items;
        hotTheme.status = 'ready';
        hotTheme.error = null;
        hotTheme.fetchedAt = at;
        renderHotThemes();
      }
      return items;
    }, function (err) {
      return failHotTheme(sort, (err && err.message) || '테마 순위를 불러오지 못했습니다.');
    });
    hotTheme.promises[sort] = p;
    return p;
  }

  function setHotThemeSort(sort) {
    if (!HOT_THEME_SORTS[sort]) sort = 'up';
    hotTheme.sort = sort;
    if (isUS()) {
      if (usHotTheme.themes.length && (Date.now() - usHotTheme.fetchedAt) < HOT_THEME_TTL_MS) {
        hotTheme.items = rankUsHotThemes(sort);
        hotTheme.status = 'ready';
        hotTheme.error = null;
        hotTheme.fetchedAt = usHotTheme.fetchedAt;
        renderHotThemes();
        return Promise.resolve(hotTheme.items);
      }
      hotTheme.items = [];
      hotTheme.status = 'loading';
      hotTheme.error = null;
      renderHotThemes();
      return loadUsHotThemes(false);
    }
    var c = hotTheme.cache[sort];
    if (c && c.items && c.items.length && (Date.now() - c.at) < HOT_THEME_TTL_MS) {
      hotTheme.items = c.items.slice();
      hotTheme.status = 'ready';
      hotTheme.error = null;
      hotTheme.fetchedAt = c.at;
      renderHotThemes();
      return Promise.resolve(hotTheme.items);
    }
    hotTheme.items = [];
    hotTheme.status = 'loading';
    hotTheme.error = null;
    renderHotThemes();
    return loadHotThemes(false, sort);
  }

  function onHotThemeClick(e) {
    var t = e.target;
    var pill = t.closest ? t.closest('.ht-pill') : null;
    if (pill) {
      var sort = pill.getAttribute('data-ht-sort');
      if (sort) setHotThemeSort(sort);
      return;
    }
    if (t.closest && t.closest('[data-ht-retry]')) { loadHotThemes(true); return; }
    var row = t.closest ? t.closest('.ht-row') : null;
    if (row) {
      var no = row.getAttribute('data-ht-no');
      var name = row.getAttribute('data-ht-name');
      if (no) {
        if (isUS()) openUsTheme(no, name);
        else openTheme(no, name, 'watch');
      }
    }
  }

  function normText(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '');
  }

  function matchThemes(q) {
    var nq = normText(q);
    if (!nq) return [];
    var out = themeCatalog.list.filter(function (t) { return normText(t.name).indexOf(nq) >= 0; });
    out.sort(function (a, b) {
      var as = normText(a.name).indexOf(nq) === 0 ? 0 : 1;
      var bs = normText(b.name).indexOf(nq) === 0 ? 0 : 1;
      if (as !== bs) return as - bs;
      return b.totalCount - a.totalCount;
    });
    return out.slice(0, 12);
  }

  function onSearchInput() {
    var q = document.getElementById('searchInput').value.trim();
    document.getElementById('searchClear').classList.toggle('hidden', !q);
    if (searchTimer) clearTimeout(searchTimer);
    if (!q) {
      searchQuery = '';
      searchSeq++;
      searchItems = [];
      searchThemes = [];
      searchAdding = null;
      renderSearchResults();
      return;
    }
    searchTimer = setTimeout(function () { doSearch(q); }, 280);
  }

  function clearSearch() {
    var inp = document.getElementById('searchInput');
    inp.value = '';
    document.getElementById('searchClear').classList.add('hidden');
    searchQuery = '';
    searchSeq++;
    searchItems = [];
    searchThemes = [];
    searchAdding = null;
    renderSearchResults();
  }

  function fetchUsStocksForQuery(q) {
    var acUrl = 'https://ac.stock.naver.com/ac?q=' + encodeURIComponent(q) + '&target=worldstock';
    return nativeFetch(acUrl).then(function (text) {
      var json = JSON.parse(text);
      return (json.items || []).filter(function (it) {
        if (!it || it.nationCode !== 'USA') return false;
        var code = String(it.reutersCode || '').toUpperCase();
        return US_CODE_RE.test(code);
      }).map(function (it) {
        return {
          code: String(it.reutersCode).toUpperCase(),
          name: String(it.name || it.reutersCode),
          typeName: String(it.typeName || it.typeCode || '')
        };
      }).slice(0, 15);
    });
  }

  function fetchStocksForQuery(q) {
    if (isUS()) return fetchUsStocksForQuery(q);
    var qu = q.toUpperCase();
    var acUrl = 'https://ac.stock.naver.com/ac?q=' + encodeURIComponent(q) + '&target=stock';
    return nativeFetch(acUrl).then(function (text) {
      var json = JSON.parse(text);
      var items = (json.items || []).filter(function (it) {
        return it && CODE_RE.test(String(it.code || '').toUpperCase()) && (it.nationCode === undefined || it.nationCode === 'KOR');
      }).map(function (it) {
        return { code: String(it.code).toUpperCase(), name: String(it.name || ''), typeName: String(it.typeName || '') };
      }).slice(0, 15);
      if (items.length) return items;
      // 자동완성에 없고 6자리 코드라면 실시간 API로 직접 확인
      if (CODE_RE.test(qu)) {
        return fetchQuotesRaw([qu], 'KR').then(function (map) {
          var d = map[qu];
          if (!d) return [];
          return [{ code: qu, name: d.name, typeName: d.marketName }];
        }, function () { return []; });
      }
      return [];
    });
  }

  function doSearch(q) {
    var seq = ++searchSeq;
    searchQuery = q;
    searchAdding = null;
    searchError = null;
    var el = document.getElementById('searchResults');
    el.innerHTML = '<div class="sr-msg">검색 중…</div>';
    var stockP = fetchStocksForQuery(q).catch(function (err) { searchError = err; return []; });
    var themeP = isUS() ? Promise.resolve([])
      : loadThemeCatalog().then(function () { return matchThemes(q); }, function () { return []; });
    Promise.all([stockP, themeP]).then(function (res) {
      if (seq !== searchSeq) return;
      searchItems = res[0];
      searchThemes = res[1];
      renderSearchResults();
    });
  }

  function searchStockCardHtml(it, idx) {
    var inGroups = groupsWithStock(it.code);
    var remain = groupsNotContaining(it.code);
    var watchTag = inGroups.length
      ? '<span class="sr-watch-tags">' + inGroups.map(function (g) {
          return '<span class="sr-watch-tag">' + esc(g.name) + ' ✓</span>';
        }).join('') + '</span>'
      : '';
    var action = '';
    if (remain.length) {
      action = '<div class="sr-actions">' +
          (inGroups.length ? '' : '<button class="sr-add-btn" data-sadd-mine="' + idx + '">＋ 나의 관심 종목에 추가</button>') +
          '<button class="sr-more-btn" data-sidx="' + idx + '">' + (inGroups.length ? '＋ 다른 카테고리에 추가 ▾' : '다른 그룹 ▾') + '</button>' +
        '</div>';
      if (searchAdding === it.code) {
        action += '<div class="sr-groups"><span class="glabel">' +
          (inGroups.length ? '담긴 그룹: ' + esc(membershipText(inGroups)) + ' — 추가할 그룹을 선택하세요' : '어느 그룹에 추가할까요?') + '</span>' +
          remain.map(function (g) {
            return '<button class="g-choice" data-sgid="' + esc(g.id) + '" data-sidx="' + idx + '">' + esc(g.name) + '</button>';
          }).join('') + '</div>';
      }
    }
    return '<div class="sr-card">' +
      '<div class="sr-main" data-open="' + esc(it.code) + '" data-name="' + esc(it.name) + '" data-market="' + esc(it.typeName || '') + '">' +
        '<div class="sr-info"><div class="sr-name">' + esc(it.name) + '</div>' +
          '<div class="sr-code">' + esc(it.code) + (it.typeName ? ' · ' + esc(it.typeName) : '') + '</div></div>' +
        watchTag + '<span class="sr-chev">›</span>' +
      '</div>' + action +
    '</div>';
  }

  function renderSearchResults() {
    var el = document.getElementById('searchResults');
    if (!searchQuery) {
      el.innerHTML = isUS()
        ? '<div class="sr-msg">미국 종목명(예: 애플, Apple) · 티커(예: AAPL)를 입력해 보세요.<br><br>결과에서 ‘나의 관심 종목’이나 미국 카테고리에 바로 담을 수 있고, 새 카테고리는 관심 종목 탭의 ＋ 새 카테고리에서 만듭니다.</div>'
        : '<div class="sr-msg">종목명(예: 삼성전자) · 종목코드(예: 005930) · 테마 키워드(예: 반도체, 로봇, 2차전지)를 입력해 보세요.<br><br>테마를 검색하면 관련주를 통째로, 또는 하나씩 담을 수 있습니다.<br>종목을 ‘나의 관심 종목’이나 직접 만든 카테고리에 바로 담을 수 있고, 새 카테고리는 관심 종목 탭의 ＋ 새 카테고리에서 만듭니다.</div>';
      return;
    }
    var html = '';
    if (searchThemes.length) {
      html += '<section class="group theme-results">' +
        '<div class="group-head"><span class="group-name"><span class="g-badge">테마</span>‘' + esc(searchQuery) + '’ 관련 테마</span>' +
          '<span class="group-count">' + searchThemes.length + '</span></div>' +
        '<div class="cards">' + searchThemes.map(function (t) {
          var chg = t.changeRate != null ? ' · 평균 ' + signedPct(t.changeRate) : '';
          return '<article class="theme-card" data-theme-no="' + esc(t.no) + '" data-theme-name="' + esc(t.name) + '">' +
            '<div class="theme-card-main">' +
              '<div class="theme-card-name">' + esc(t.name) + '</div>' +
              '<div class="theme-card-sub">관련주 ' + t.totalCount + '종목' + chg + '</div>' +
            '</div>' +
            '<button class="tc-btn" data-theme-open="' + esc(t.no) + '" data-theme-name="' + esc(t.name) + '">관련주 보기 ›</button>' +
          '</article>';
        }).join('') + '</div>' +
      '</section>';
    }
    if (searchItems.length) {
      html += '<section class="group">' +
        '<div class="group-head"><span class="group-name"><span class="g-badge">종목</span>검색된 종목</span>' +
          '<span class="group-count">' + searchItems.length + '</span></div>' +
        '<div class="cards">' + searchItems.map(function (it, idx) { return searchStockCardHtml(it, idx); }).join('') + '</div>' +
      '</section>';
    }
    if (!html) {
      html = '<div class="sr-msg">‘' + esc(searchQuery) + '’ 검색 결과가 없습니다.' +
        (searchError ? '<br>종목 검색 오류: ' + esc(searchError.message || '') : '') +
        (isUS() ? '<br>미국 종목명(한/영) · 티커를 확인해 주세요.' : '<br>종목명 · 종목코드(6자리) · 테마 키워드를 확인해 주세요.') + '</div>';
    }
    el.innerHTML = html;
  }

  function addSingleToMine(it) {
    var res = addStockToGroup('mine', { code: it.code, name: it.name });
    if (res.ok) {
      toast('‘' + it.name + '’을(를) 나의 관심 종목에 추가했습니다.');
      refreshAfterAdd(it.code);
    } else {
      toast('이미 ‘나의 관심 종목’에 있습니다.');
    }
  }

  function onSearchResultsClick(e) {
    var t = e.target;
    var themeCard = t.closest ? t.closest('.theme-card') : null;
    if (themeCard) {
      var tno = themeCard.getAttribute('data-theme-no');
      if (tno) openTheme(tno, themeCard.getAttribute('data-theme-name'));
      return;
    }
    var gbtn = t.closest ? t.closest('.g-choice') : null;
    if (gbtn) {
      var gid = gbtn.getAttribute('data-sgid');
      var idx = Number(gbtn.getAttribute('data-sidx'));
      var item = searchItems[idx];
      if (!item) return;
      var res = addStockToGroup(gid, { code: item.code, name: item.name });
      searchAdding = null;
      if (res.ok) {
        toast('‘' + item.name + '’을(를) ‘' + res.group.name + '’에 추가했습니다.');
        refreshAfterAdd(item.code);
      } else {
        toast('이미 ‘' + res.group.name + '’에 있습니다.');
      }
      renderSearchResults();
      return;
    }
    var mineBtn = t.closest ? t.closest('[data-sadd-mine]') : null;
    if (mineBtn) {
      var mi = Number(mineBtn.getAttribute('data-sadd-mine'));
      var mit = searchItems[mi];
      if (!mit) return;
      addSingleToMine(mit);
      renderSearchResults();
      return;
    }
    var moreBtn = t.closest ? t.closest('[data-sidx]') : null;
    if (moreBtn) {
      var mIdx = Number(moreBtn.getAttribute('data-sidx'));
      var mit2 = searchItems[mIdx];
      if (!mit2) return;
      searchAdding = (searchAdding === mit2.code) ? null : mit2.code;
      renderSearchResults();
      return;
    }
    var main = t.closest ? t.closest('.sr-main') : null;
    if (main) {
      var code = main.getAttribute('data-open');
      if (!code) return;
      openDetail(code, main.getAttribute('data-name'), main.getAttribute('data-market'));
    }
  }

  /* ---------- 테마 관련주 화면 ---------- */
  function findThemeGroup(no) {
    var gid = 'theme_' + no;
    for (var i = 0; i < watchlist.groups.length; i++) {
      if (watchlist.groups[i].id === gid) return watchlist.groups[i];
    }
    return null;
  }

  function fetchThemeStocks(no) {
    function pageFetch(p) {
      var url = 'https://m.stock.naver.com/api/stocks/theme/' + encodeURIComponent(no) + '?page=' + p + '&pageSize=60';
      return nativeFetch(url).then(function (text) { return JSON.parse(text); });
    }
    return pageFetch(1).then(function (first) {
      var total = num(first.totalCount) || (first.stocks ? first.stocks.length : 0);
      var pages = Math.max(1, Math.min(5, Math.ceil(total / 60)));
      var rest = [];
      for (var p = 2; p <= pages; p++) rest.push(pageFetch(p).catch(function () { return { stocks: [] }; }));
      return Promise.all(rest).then(function (others) {
        var all = (first.stocks || []).slice();
        others.forEach(function (o) { (o.stocks || []).forEach(function (s) { all.push(s); }); });
        var seen = {};
        var out = [];
        all.forEach(function (s) {
          if (!s) return;
          if (s.stockEndType && s.stockEndType !== 'stock') return;
          var code = String(s.itemCode || '').toUpperCase();
          if (!CODE_RE.test(code) || seen[code]) return;
          seen[code] = true;
          var price = num(s.closePriceRaw); if (price == null) price = num(s.closePrice);
          var ratio = num(s.fluctuationsRatioRaw); if (ratio == null) ratio = num(s.fluctuationsRatio);
          out.push({
            code: code, name: s.stockName || code,
            marketName: s.stockExchangeType ? (s.stockExchangeType.nameKor || '') : '',
            price: price, ratio: ratio,
            dir: (s.compareToPreviousPrice && s.compareToPreviousPrice.name) || 'EVEN'
          });
        });
        return { stocks: out, totalCount: total, groupInfo: first.groupInfo || {}, desc: first.themeDescription || '' };
      });
    });
  }

  /* v1.6.6: 미국 주식 '주목받는 테마' → 관련주 목록(현재가·등락률·원화 환산) · 항목 누르면 상세 차트 */
  function openUsTheme(id, name) {
    var th = null;
    for (var i = 0; i < usHotTheme.themes.length; i++) {
      if (usHotTheme.themes[i].no === String(id)) { th = usHotTheme.themes[i]; break; }
    }
    if (!th) return;
    themeSeq++;
    themeAdding = null;
    themeReturnTab = 'watch';
    if (activeTab !== 'search') {
      setActiveTab('search');
      resetListScroll();
    }
    currentTheme = {
      no: th.no, name: th.name, loading: false, error: null,
      stocks: th.stocks.slice(), totalCount: th.stocks.length, desc: '', us: true
    };
    document.getElementById('searchPane').classList.remove('active');
    document.getElementById('themePane').classList.add('active');
    document.getElementById('themeTitle').textContent = currentTheme.name;
    document.getElementById('themeSub').textContent = '관련주를 불러오는 중…';
    document.getElementById('themeActions').innerHTML = '';
    document.getElementById('themeList').innerHTML = '<div class="empty">관련주를 불러오는 중…</div>';
    scrollListToPane(document.getElementById('themePane'));
    renderThemeView();
  }

  function openTheme(no, name, fromTab) {
    var seq = ++themeSeq;
    themeAdding = null;
    themeReturnTab = (fromTab === 'watch') ? 'watch' : 'search';
    // v1.6.6: 관심 종목 탭의 '주목받는 테마'에서 열면 검색 탭의 테마 상세 패널로 전환해 관련주를 바로 보여 준다.
    if (fromTab === 'watch' && activeTab !== 'search') {
      setActiveTab('search');
      resetListScroll();
    }
    currentTheme = { no: String(no), name: name || '테마', loading: true, error: null, stocks: [], totalCount: null, desc: '' };
    document.getElementById('searchPane').classList.remove('active');
    document.getElementById('themePane').classList.add('active');
    document.getElementById('themeTitle').textContent = currentTheme.name;
    document.getElementById('themeSub').textContent = '관련주를 불러오는 중…';
    document.getElementById('themeActions').innerHTML = '';
    document.getElementById('themeList').innerHTML = '<div class="empty">관련주를 불러오는 중…</div>';
    scrollListToPane(document.getElementById('themePane'));
    fetchThemeStocks(no).then(function (res) {
      if (seq !== themeSeq || !currentTheme) return;
      currentTheme.loading = false;
      currentTheme.stocks = res.stocks;
      currentTheme.totalCount = res.totalCount;
      currentTheme.desc = res.desc;
      if (res.groupInfo && res.groupInfo.name) currentTheme.name = res.groupInfo.name;
      renderThemeView();
    }).catch(function (err) {
      if (seq !== themeSeq || !currentTheme) return;
      currentTheme.loading = false;
      currentTheme.error = err;
      renderThemeView();
    });
  }

  function closeTheme() {
    themeSeq++;
    currentTheme = null;
    document.getElementById('themePane').classList.remove('active');
    document.getElementById('searchPane').classList.add('active');
    var back = themeReturnTab;
    themeReturnTab = 'search';
    if (back === 'watch') {
      setActiveTab('watch');
      resetListScroll();
      return;
    }
    if (activeTab !== 'search') {
      setActiveTab('search');
      return;
    }
    scrollListToPane(document.getElementById('searchPane'));
  }

  function addThemeGroup() {
    if (!currentTheme || currentTheme.loading) return;
    if (findThemeGroup(currentTheme.no)) return;
    var stocks = currentTheme.stocks.map(function (s) { return { code: s.code, name: s.name }; });
    if (!stocks.length) { toast('추가할 관련주가 없습니다.'); return; }
    watchlist.groups.push({
      id: 'theme_' + currentTheme.no, name: currentTheme.name, kind: 'theme', themeNo: currentTheme.no, stocks: stocks
    });
    saveWatchlist();
    renderList();
    updateListQuotes();
    updateAllSignals();
    refreshQuotes();
    ensureAllDaily(false);
    toast('‘' + currentTheme.name + '’ 관련주 ' + stocks.length + '종목을 관심 종목에 추가했습니다.');
    renderThemeView();
  }

  function removeThemeGroupByNo(no) {
    var gid = 'theme_' + no;
    var g = null;
    for (var i = 0; i < watchlist.groups.length; i++) if (watchlist.groups[i].id === gid) g = watchlist.groups[i];
    if (!g) return;
    watchlist.groups = watchlist.groups.filter(function (x) { return x.id !== gid; });
    saveWatchlist();
    renderList();
    updateListQuotes();
    updateAllSignals();
    toast('‘' + g.name + '’ 테마 그룹을 삭제했습니다.');
  }

  function renderThemeView() {
    var t = currentTheme;
    if (!t || t.loading) return;
    var el = document.getElementById('themeList');
    var act = document.getElementById('themeActions');
    if (t.error) {
      document.getElementById('themeSub').textContent = '불러오기 실패';
      act.innerHTML = '';
      el.innerHTML = '<div class="sr-msg">관련주를 불러오지 못했습니다.<br>' + esc(t.error.message || '') +
        '<br><br><button class="mine-search-btn" data-theme-close="1">검색 결과로 돌아가기</button></div>';
      return;
    }
    var added = findThemeGroup(t.no);
    var n = t.stocks.length;
    var avg = null;
    if (n) {
      var s = 0, c = 0;
      t.stocks.forEach(function (x) { if (x.ratio != null) { s += x.ratio; c++; } });
      if (c) avg = s / c;
    }
    document.getElementById('themeTitle').textContent = t.name;
    document.getElementById('themeSub').textContent = '관련주 ' + n + '종목' + (avg != null ? ' · 평균 등락률 ' + signedPct(avg) : '') + ' · 항목을 누르면 상세 차트';
    if (added) {
      act.innerHTML = '<button class="btn-done" disabled>✓ 관심 종목에 추가됨 (' + added.stocks.length + '종목)</button>' +
        '<button class="danger-btn" data-theme-remove="1">테마 삭제</button>';
    } else {
      act.innerHTML = '<button class="primary-btn" data-theme-addall="1">＋ 전체 관심종목 추가 (' + n + '종목)</button>';
    }
    var html = '';
    if (t.desc) html += '<div class="theme-desc">' + esc(t.desc) + '</div>';
    html += '<div class="cards" style="margin-top:8px">' + t.stocks.map(function (s) {
      var inGroups = groupsWithStock(s.code);
      var remain = groupsNotContaining(s.code);
      var cls = s.dir === 'FALLING' ? 'down' : s.dir === 'RISING' ? 'up' : 'flat';
      var ar = s.dir === 'FALLING' ? '▼' : s.dir === 'RISING' ? '▲' : '−';
      var btn = '<button class="th-add' + (inGroups.length ? ' added' : '') + '" data-thadd="' + esc(s.code) + '">' + (inGroups.length ? '✓ 담김' : '＋ 관심') + '</button>';
      var krwLine = '';
      if (t.us && s.price != null && fxCache.rate) {
        krwLine = '<div class="th-krw">≈ ' + fmtNum(Math.round(s.price * fxCache.rate)) + '원</div>';
      }
      var card = '<article class="th-card" data-code="' + esc(s.code) + '" data-name="' + esc(s.name) + '" data-market="' + esc(s.marketName || '') + '">' +
        '<div class="th-left"><div class="c-name">' + esc(s.name) + '</div>' +
          '<div class="c-meta">' + esc(s.code) + (s.marketName ? ' · ' + esc(s.marketName) : '') + '</div></div>' +
        '<div class="th-right"><div class="c-price ' + cls + '">' + fmtMoney(s.price) + '</div>' +
          '<div class="c-chg ' + cls + '">' + ar + ' ' + signedPct(s.ratio) + '</div>' + krwLine + '</div>' +
        btn +
      '</article>';
      var chooser = '';
      if (themeAdding === s.code) {
        chooser = '<div class="sr-groups th-groups"><span class="glabel">' +
          (inGroups.length ? '담긴 그룹: ' + esc(membershipText(inGroups)) + ' — 추가할 그룹을 선택하세요' : '어느 그룹에 추가할까요?') + '</span>' +
          (remain.length
            ? remain.map(function (g) {
                return '<button class="g-choice" data-tgid="' + esc(g.id) + '" data-thcode="' + esc(s.code) + '">' + esc(g.name) + '</button>';
              }).join('')
            : '<span class="muted">모든 그룹에 이미 담겨 있습니다.</span>') + '</div>';
      }
      return '<div class="th-item">' + card + chooser + '</div>';
    }).join('') + '</div>';
    el.innerHTML = html;
  }

  function onThemeActionsClick(e) {
    var t = e.target;
    if (t.closest && t.closest('[data-theme-addall]')) {
      addThemeGroup();
      return;
    }
    if (t.closest && t.closest('[data-theme-remove]')) {
      if (!currentTheme) return;
      var no = currentTheme.no;
      var nm = currentTheme.name;
      confirmDialog('‘' + nm + '’ 테마 그룹을 관심 종목에서 삭제할까요?', '삭제').then(function (ok) {
        if (!ok) return;
        removeThemeGroupByNo(no);
        if (currentTheme && currentTheme.no === no) renderThemeView();
      });
    }
  }

  function onThemeListClick(e) {
    var t = e.target;
    if (t.closest && t.closest('[data-theme-close]')) { closeTheme(); return; }
    var gbtn = t.closest ? t.closest('.g-choice') : null;
    if (gbtn) {
      var gid = gbtn.getAttribute('data-tgid');
      var gcode = gbtn.getAttribute('data-thcode');
      var gs = null;
      if (currentTheme) currentTheme.stocks.forEach(function (x) { if (x.code === gcode) gs = x; });
      if (!gs) return;
      var gres = addStockToGroup(gid, { code: gs.code, name: gs.name });
      themeAdding = null;
      if (gres.ok) {
        toast('‘' + gs.name + '’을(를) ‘' + gres.group.name + '’에 추가했습니다.');
        refreshAfterAdd(gs.code);
      } else {
        toast('이미 ‘' + gres.group.name + '’에 있습니다.');
      }
      if (currentTheme) renderThemeView();
      return;
    }
    var addBtn = t.closest ? t.closest('[data-thadd]') : null;
    if (addBtn) {
      var code = addBtn.getAttribute('data-thadd');
      var s = null;
      if (currentTheme) currentTheme.stocks.forEach(function (x) { if (x.code === code) s = x; });
      if (!s) return;
      themeAdding = (themeAdding === code) ? null : code;
      if (currentTheme) renderThemeView();
      return;
    }
    var card = t.closest ? t.closest('.th-card') : null;
    if (card) openDetail(card.getAttribute('data-code'), card.getAttribute('data-name'), card.getAttribute('data-market'));
  }

  /* ============================================================
   * 9.5. 목록 화면 스크롤 보정 (v1.5.1)
   *  - html/body/#app 은 overflow:hidden 이라, WebView 가 키보드 포커스로 scrollTop 을
   *    밀어 두면 그대로 굳어 스크롤이 막힌다. 전환·포커스 해제·뒤로가기·리사이즈마다 0으로 되돌린다.
   *  - 목록 화면의 세로 스크롤은 #listView 하나가 전담한다.
   * ============================================================ */
  function resetAncestorScroll() {
    try { if (document.documentElement) document.documentElement.scrollTop = 0; } catch (e) {}
    try { if (document.body) document.body.scrollTop = 0; } catch (e2) {}
    try {
      var appEl = document.getElementById('app');
      if (appEl) appEl.scrollTop = 0;
    } catch (e3) {}
  }

  function resetListScroll() {
    resetAncestorScroll();
    try {
      var listEl = document.getElementById('listView');
      if (listEl) listEl.scrollTop = 0;
    } catch (e) {}
  }

  // #listView 안에서 el 이 sticky 상단바 바로 아래에 오도록 맞춘다(테마 열기/닫기 시 사용).
  function scrollListToPane(el) {
    resetAncestorScroll();
    try {
      var listEl = document.getElementById('listView');
      if (!listEl) return;
      var top = 0;
      if (el && el.getBoundingClientRect && listEl.getBoundingClientRect) {
        top = (el.getBoundingClientRect().top - listEl.getBoundingClientRect().top) + (listEl.scrollTop || 0);
      }
      var tb = document.querySelector ? document.querySelector('#listView > .topbar') : null;
      var tbH = 0;
      if (tb && tb.getBoundingClientRect) tbH = tb.getBoundingClientRect().height || 0;
      listEl.scrollTop = Math.max(0, top - tbH);
    } catch (e2) {}
  }

  /* ============================================================
   * 10. 탭 전환
   * ============================================================ */
  function currentSegTab() { return activeTab === 'paper' ? paperSubTab : activeTab; }

  // 세그먼트 탭(관심 종목·오늘 급등주·종목 검색)과 각 패널, paper-mode 표시 상태 적용
  function applyListTabState(segTab, paperOn) {
    var listEl = document.getElementById('listView');
    if (listEl) listEl.classList.toggle('paper-mode', !!paperOn);
    var segs = document.querySelectorAll('#segTabs .seg');
    for (var i = 0; i < segs.length; i++) {
      segs[i].classList.toggle('active', segs[i].getAttribute('data-tab') === segTab);
    }
    document.getElementById('watchTab').classList.toggle('active', segTab === 'watch');
    document.getElementById('gainersTab').classList.toggle('active', segTab === 'gainers');
    document.getElementById('losersTab').classList.toggle('active', segTab === 'losers');
    document.getElementById('searchTab').classList.toggle('active', segTab === 'search');
    document.getElementById('paperTab').classList.toggle('active', !!paperOn);
  }

  function openSegTabContent(segTab) {
    if (segTab === 'gainers') {
      loadGainers(false);
    } else if (segTab === 'losers') {
      loadLosers(false);
    } else if (segTab === 'search') {
      renderSearchResults();
      if (!isUS()) loadThemeCatalog();
      scrollListToPane(document.getElementById('searchPane'));
      setTimeout(function () {
        try { document.getElementById('searchInput').focus(); } catch (e) {}
        resetAncestorScroll();
        setTimeout(resetAncestorScroll, 200);
      }, 150);
    } else {
      updateListQuotes();
      updateAllSignals();
      renderHotThemes();
      if (activeTab !== 'paper') loadHotThemes(false);
    }
  }

  function setActiveTab(tab) {
    activeTab = tab;
    resetListScroll(); // 어느 탭으로 옮기든 맨 위(지수·추천 종목·뉴스)부터 보이게
    // 💼 모의투자 전용 화면(왼쪽 메뉴에서만 진입): 지수 바 → 투자내역 → 국장/미장 버튼 → 세그먼트 탭/목록
    var paperOn = tab === 'paper';
    if (paperOn) paperSubTab = 'watch';
    var segTab = paperOn ? paperSubTab : tab;
    applyListTabState(segTab, paperOn);
    openSegTabContent(segTab);
    if (paperOn) {
      renderPaper();
      fetchUsdKrw(false);
      refreshPaperQuotes();
    }
  }

  // 모의투자 화면 안에서 세그먼트 탭(관심 종목·오늘 급등주·종목 검색) 전환 — 모의투자 UI 유지
  function setPaperSubTab(tab) {
    if (activeTab !== 'paper') { setActiveTab(tab); return; }
    paperSubTab = (tab === 'gainers' || tab === 'losers' || tab === 'search') ? tab : 'watch';
    resetListScroll();
    applyListTabState(paperSubTab, true);
    openSegTabContent(paperSubTab);
    renderPaper();
    renderPaperMarketToggle();
  }

  /* ============================================================
   * 11. 상세 화면
   * ============================================================ */
  function isDetailActive() {
    return document.getElementById('detailView').classList.contains('active');
  }

  function showView(name) {
    document.getElementById('listView').classList.toggle('active', name === 'list');
    document.getElementById('detailView').classList.toggle('active', name === 'detail');
    resetAncestorScroll();
  }

  function detailName() {
    var b = usBasicCache && usBasicCache[currentCode];
    if (b && b.name) return b.name;
    var s = findStock(currentCode);
    if (s) return s.stock.name;
    var q = quotes[currentCode];
    if (q && q.name) return q.name;
    if (detailFallback && detailFallback.name) return detailFallback.name;
    return currentCode || '';
  }

  /* 🕗 v2.1.8: 국내 시간외 단일가(장 마감 후) 판정 —
   *  네이버 국내 실시간 시세는 정규장(09:00~15:30)이 끝나고 시간외 단일가가 열려 있는 동안에도
   *  marketStatus 'OPEN' · marketSessionType 'regularMarket' 을 그대로 내려 주고, 정규장 체결 시각
   *  (localTradedAt)은 15:30:00 에 멈춰 있다. 반면 overMarketPriceInfo 는
   *  { tradingSessionType: 'AFTER_MARKET', overMarketStatus: 'OPEN', localTradedAt: <계속 갱신> } 이다.
   *  (2026-12-29 15:53 KST 실측: marketStatus OPEN · detail break · tradedAt 15:30:00 · over AFTER_MARKET OPEN · over tradedAt 15:53:55)
   *  → over 쪽이 AFTER_MARKET · OPEN 이면서 '정규장이 실제로 열려 있지 않다'는 근거가 있을 때만
   *    시간외로 본다(정규장 중 오판 방지). 미국 주식(프리/애프터)에는 쓰지 않는다. */
  function isoTimeMs(s) {
    if (!s) return null;
    var t = Date.parse(String(s).replace(/(\.\d{3})\d+/, '$1'));
    return isNaN(t) ? null : t;
  }

  function isKrAfterMarketOpen(q, nowMs) {
    if (!q) return false;
    var ovs = String(q.overStatus || '').toUpperCase();
    if (ovs !== 'OPEN') return false;
    var ovsess = String(q.overSession || '').toUpperCase();
    if (ovsess !== 'AFTER_MARKET' && q.session !== 'afterMarket') return false;
    nowMs = nowMs == null ? Date.now() : nowMs;
    // ① 주말(토·일)이면 국내 정규장은 열려 있을 수 없다
    if (isMarketWeekend('KR', nowMs)) return true;
    // ② KST 벽시계가 정규장(09:00~15:30) 밖이면 정규장 LIVE 가 아니다 (15:30 이상 · 09:00 미만)
    var p = kstTimeParts(nowMs);
    if (p.secOfDay < 9 * 3600 || p.secOfDay >= 15 * 3600 + 30 * 60) return true;
    // ③ 네이버가 정규장 상태 세부를 'break' 로 보내면 정규장 중이 아니다
    if (String(q.marketDetail || '').toLowerCase() === 'break') return true;
    // ④ 정규장 체결 시각이 오늘 정규장 종료(15:30)에 멈춰 있고, 시간외 체결 시각이 그보다 1분 이상 최신
    var tReg = isoTimeMs(q.tradedAt);
    var tOver = isoTimeMs(q.overTradedAt);
    if (tReg != null) {
      var rp = kstTimeParts(tReg);
      if (rp.y !== p.y || rp.m !== p.m || rp.d !== p.d) return true;   // 정규장 tradedAt 이 오늘 날짜가 아님(이전 거래일)
      if (rp.secOfDay >= 15 * 3600 + 30 * 60) return true;            // 오늘 15:30 이후/같음(종료 스냅샷)
      if (tOver != null && tOver - tReg >= 60000) return true;
    }
    return false;
  }

  /* 🕗 v2.1.8: 국내 정규장이 실제로 진행 중인지 — marketStatus OPEN 이어도 정규장(09:00~15:30) 밖이거나
   *  시간외 근거(주말 · 세부 'break' · 정규장 체결 시각 정지 등)가 있으면 false. 미국 주식에는 쓰지 않는다. */
  function isKrRegularLive(q, nowMs) {
    if (!q) return false;
    nowMs = nowMs == null ? Date.now() : nowMs;
    if (isMarketWeekend('KR', nowMs)) return false;
    var p = kstTimeParts(nowMs);
    if (p.secOfDay < 9 * 3600 || p.secOfDay >= 15 * 3600 + 30 * 60) return false;
    if (isKrAfterMarketOpen(q, nowMs)) return false;
    return true;
  }

  function marketState(q, market, nowMs) {
    var ms = (q.marketStatus || '').toUpperCase();
    var ss = q.session || '';
    var ovs = (q.overStatus || '').toUpperCase();
    var ovsess = String(q.overSession || '').toUpperCase();
    var mkt = market || currentMarket;
    if (ms === 'OPEN' || (ss === 'regularMarket' && ms !== 'CLOSE')) {
      // 🕗 v2.1.8: 국내 시간외 단일가 중에는 marketStatus OPEN 이 정규장이 아니므로 '장 마감 · 시간외' 로 표시
      if (mkt !== 'US' && !isKrRegularLive(q, nowMs)) {
        if (ovs === 'OPEN' && (ovsess === 'PRE_MARKET' || ss === 'preMarket')) return { text: '장 시작 전', cls: '' };
        if (ovs === 'OPEN' && (ovsess === 'AFTER_MARKET' || ss === 'afterMarket')) return { text: '장 마감 · 시간외', cls: 'after' };
        return { text: isMarketWeekend(mkt, nowMs) ? '휴장' : '장 마감', cls: '' };
      }
      return { text: '장중', cls: 'open' };
    }
    if (ss === 'preMarket' && ovs === 'OPEN') return { text: '장 시작 전', cls: '' };
    if ((ss === 'afterMarket' && ovs === 'OPEN') || (ms === 'AFTER' && ovs === 'OPEN')) return { text: '장 마감 · 시간외', cls: 'after' };
    if (ms === 'CLOSE' || ovs === 'CLOSE') return { text: isMarketWeekend(mkt, nowMs) ? '휴장' : '장 마감', cls: '' };
    return { text: ms || '—', cls: '' };
  }

  /* ---------- ⏸ v2.0.8: 모의투자 시장 거래 가능 상태 판별 (KR / US 공통) ----------
   *  - 해당 종목 시세(q)의 시장 상태가 장중(OPEN) 또는 거래 가능한 프리/애프터(overStatus OPEN) 이면 true
   *  - CLOSE · 주말/휴장 · 상태 미확인 은 false
   *  - false 일 때: 즉시 매수/매도는 차단하고 예약 주문만 등록 가능 · 대기 중 예약 주문도 체결하지 않는다. */
  function isPaperMarketTradable(q) {
    if (!q) return false;
    var ms = String(q.marketStatus || '').toUpperCase();
    var ss = q.session || '';
    var ovs = String(q.overStatus || '').toUpperCase();
    if (ms === 'OPEN') return true;
    if (ms === 'AFTER' && ovs === 'OPEN') return true;
    if ((ss === 'preMarket' || ss === 'afterMarket') && ovs === 'OPEN') return true;
    if (ss === 'regularMarket' && ms && ms !== 'CLOSE') return true;
    return false;
  }

  /* 시장이 닫혀 즉시 체결을 막을 때 보여 주는 안내 (v2.0.8) */
  var PAPER_MARKET_CLOSED_MSG = '현재 휴장(장 마감) 상태라 즉시 체결할 수 없어요. 예약 주문을 이용해 주세요!';

  function statHtml(label, value, cls) {
    return '<div class="stat"><div class="stat-l">' + label + '</div>' +
      '<div class="stat-v' + (cls ? ' ' + cls : '') + '">' + esc(value) + '</div></div>';
  }

  function fetchUsBasic(code) {
    if (!isUS()) return Promise.resolve(null);
    if (usBasicCache[code]) return Promise.resolve(usBasicCache[code]);
    var epoch = stateEpoch;
    var market = currentMarket;
    var url = 'https://api.stock.naver.com/stock/' + encodeURIComponent(code) + '/basic';
    return nativeFetch(url).then(function (text) {
      if (epoch !== stateEpoch || market !== currentMarket) return null;
      var d = JSON.parse(text);
      var info = {
        code: code,
        name: d.stockName || d.stockNameEng || code,
        nameEng: d.stockNameEng || '',
        marketName: d.stockExchangeType ? (d.stockExchangeType.nameKor || d.stockExchangeType.name || '') : (d.stockExchangeName || ''),
        currency: d.currencyType ? (d.currencyType.code || 'USD') : 'USD',
        price: num(d.closePriceRaw) != null ? num(d.closePriceRaw) : num(d.closePrice),
        change: num(d.compareToPreviousClosePriceRaw) != null ? num(d.compareToPreviousClosePriceRaw) : num(d.compareToPreviousClosePrice),
        ratio: num(d.fluctuationsRatioRaw) != null ? num(d.fluctuationsRatioRaw) : num(d.fluctuationsRatio),
        dir: (d.compareToPreviousPrice && d.compareToPreviousPrice.name) || 'EVEN',
        open: num(d.openPriceRaw) != null ? num(d.openPriceRaw) : num(d.openPrice),
        high: num(d.highPriceRaw) != null ? num(d.highPriceRaw) : num(d.highPrice),
        low: num(d.lowPriceRaw) != null ? num(d.lowPriceRaw) : num(d.lowPrice),
        volume: num(d.accumulatedTradingVolumeRaw) != null ? num(d.accumulatedTradingVolumeRaw) : num(d.accumulatedTradingVolume),
        marketStatus: d.marketStatus || '', tradedAt: d.localTradedAt || ''
      };
      // 💰 v1.10.0: 미국 주식 배당 정보 — basic 응답 stockItemTotalInfos(rCode: dividendYieldRatio·dividend·dividendAt·exDividendAt)
      info.dividend = parseUsDividendInfo(d.stockItemTotalInfos);
      usBasicCache[code] = info;
      if (!quotes[code] && info.price != null) {
        quotes[code] = {
          code: code, name: info.name, price: info.price, change: info.change, ratio: info.ratio, dir: info.dir,
          open: info.open, high: info.high, low: info.low, volume: info.volume, valueText: '',
          marketName: info.marketName, exchangeCode: '', marketStatus: info.marketStatus, session: '',
          tradedAt: info.tradedAt, currency: info.currency, overPrice: null
        };
      }
      if (currentCode === code && epoch === stateEpoch) {
        detailFallback.name = info.name || detailFallback.name;
        detailFallback.market = info.marketName || detailFallback.market;
        updateDetailHeader();
        updateDetailQuote();
        renderDividendSection(code);   // 💰 v1.10.0: 미국 종목 배당 정보 표시
      }
      return info;
    }, function () { return null; });
  }

  /* ---------- 💰 v1.10.0: 종목 상세 배당 정보 (국내 · 미국) ----------
   *  - 미국: api.stock.naver.com/stock/{code}/basic → stockItemTotalInfos
   *      dividendYieldRatio(배당수익률) · dividend(주당배당금) · exDividendAt(배당락일) · dividendAt(배당일)
   *  - 국내: stock.naver.com/api/domestic/detail/{code}/detail?codeType=KRX →
   *      dividendRate(배당수익률 %) · dividendAmount(주당배당금 원)
   *  - 무배당/값 없음 → `배당 없음` 안내 */
  function cleanDividendDate(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s || s === 'N/A' || s === 'null' || s === '-') return '';
    return s.replace(/\.$/, '');
  }

  function parseUsDividendInfo(totalInfos) {
    var map = {};
    (Array.isArray(totalInfos) ? totalInfos : []).forEach(function (t) {
      if (t && t.code) map[String(t.code)] = t.value;
    });
    var yTxt = String(map.dividendYieldRatio == null ? '' : map.dividendYieldRatio).trim();
    var dTxt = String(map.dividend == null ? '' : map.dividend).trim();
    var yNum = num(yTxt.replace(/[^0-9.\-]/g, ''));
    var dNum = num(dTxt.replace(/[^0-9.\-]/g, ''));
    var hasY = !!(yTxt && yTxt !== 'N/A' && yNum != null && yNum > 0);
    var hasD = !!(dTxt && dTxt !== 'N/A' && dNum != null && dNum > 0);
    if (!hasY && !hasD) return { has: false };
    return {
      has: true,
      yieldText: hasY ? (yTxt.indexOf('%') >= 0 ? yTxt : yTxt + '%') : '—',
      dpsText: hasD ? fmtUsd(dNum) : '—',
      exDate: cleanDividendDate(map.exDividendAt),
      payDate: cleanDividendDate(map.dividendAt)
    };
  }

  function parseKrDividend(d) {
    if (!d) return { has: false };
    var rate = num(d.dividendRate);
    var dps = num(d.dividendAmount);
    var hasR = rate != null && rate > 0;
    var hasD = dps != null && dps > 0;
    if (!hasR && !hasD) return { has: false };
    return {
      has: true,
      yieldText: hasR ? rate + '%' : '—',
      dpsText: hasD ? fmtNum(dps) + '원' : '—',
      exDate: '', payDate: ''
    };
  }

  function renderDividendSection(code) {
    var sec = document.getElementById('secDividend');
    var body = document.getElementById('dividendBody');
    var sub = document.getElementById('dividendSub');
    if (!sec || !body) return;
    if (!code) { sec.classList.add('hidden'); return; }
    sec.classList.remove('hidden');
    var us = isUS();
    var info = us ? (usBasicCache[code] && usBasicCache[code].dividend) : dividendCache[code];
    if (!info) {
      body.innerHTML = '<div class="muted pad">배당 정보를 불러오는 중…</div>';
      if (sub) sub.textContent = '';
      return;
    }
    if (!info.has) {
      body.innerHTML = '<div class="dividend-none" id="dividendNone">배당 없음<span class="dividend-none-sub">배당금을 지급하지 않는 종목이에요</span></div>';
      if (sub) sub.textContent = '';
      return;
    }
    var html = '<div class="stats-grid dividend-grid">' +
      '<div class="stat"><div class="stat-l">배당수익률</div><div class="stat-v" id="divYield">' + esc(info.yieldText || '—') + '</div></div>' +
      '<div class="stat"><div class="stat-l">' + (us ? '주당 배당금 (연간)' : '주당 배당금') + '</div><div class="stat-v" id="divDps">' + esc(info.dpsText || '—') + '</div></div>';
    if (info.exDate) html += '<div class="stat"><div class="stat-l">배당락일</div><div class="stat-v" id="divExDate">' + esc(info.exDate) + '</div></div>';
    if (info.payDate) html += '<div class="stat"><div class="stat-l">' + (us ? '배당 지급일' : '배당일') + '</div><div class="stat-v" id="divPayDate">' + esc(info.payDate) + '</div></div>';
    html += '</div>';
    body.innerHTML = html;
    if (sub) sub.textContent = us ? '최근 배당 기준 · 미국' : '최근 결산 기준';
  }

  /* 💵 v1.10.0: 실시간 USD/KRW 환율 배지 — `💵 1달러 = 1,340.2원` + 전일 대비 등락폭/등락률 */
  function fmtFxRate(v) {
    if (v == null || !isFinite(v)) return '—';
    var s = (Math.round(v * 10) / 10).toFixed(1);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  function fmtFxChange(v) {
    if (v == null || !isFinite(v)) return '—';
    var s = (Math.round(v * 100) / 100).toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  function fxDirName(q) {
    if (!q) return 'EVEN';
    if (q.dir === 'RISING' || q.dir === 'FALLING' || q.dir === 'EVEN') return q.dir;
    if (q.change != null && q.change > 0) return 'RISING';
    if (q.change != null && q.change < 0) return 'FALLING';
    return 'EVEN';
  }

  function fxChangeText(q) {
    if (!q || (q.change == null && q.ratio == null)) return '—';
    var dir = fxDirName(q);
    var cls = dir === 'RISING' ? 'up' : dir === 'FALLING' ? 'down' : 'flat';
    var arrow = cls === 'up' ? '▲' : cls === 'down' ? '▼' : '−';
    var parts = [];
    if (q.change != null && isFinite(q.change)) {
      parts.push((q.change > 0 ? '+' : q.change < 0 ? '-' : '') + fmtFxChange(Math.abs(q.change)) + '원');
    }
    if (q.ratio != null && isFinite(q.ratio)) {
      parts.push((q.ratio > 0 ? '+' : '') + q.ratio.toFixed(2) + '%');
    }
    return arrow + ' ' + parts.join(' ');
  }

  function renderFxBadge() {
    var el = document.getElementById('fxBadge');
    if (!el) return;
    var us = isUS();
    el.classList.toggle('hidden', !us);
    if (!us) return;
    var rate = fxQuote.rate != null ? fxQuote.rate : fxCache.rate;
    var rateEl = document.getElementById('fxRate');
    if (rateEl) rateEl.textContent = '1달러 = ' + (rate != null && isFinite(rate) ? fmtFxRate(rate) + '원' : '—');
    var chgEl = document.getElementById('fxChange');
    if (chgEl) {
      var hasChg = fxQuote.rate != null && (fxQuote.change != null || fxQuote.ratio != null);
      var dir = fxDirName(fxQuote);
      chgEl.className = 'fx-chg ' + (dir === 'RISING' ? 'up' : dir === 'FALLING' ? 'down' : 'flat');
      chgEl.textContent = hasChg ? fxChangeText(fxQuote) : '—';
    }
    if (el.setAttribute) el.setAttribute('aria-label', '실시간 원/달러 환율 ' + (rateEl ? rateEl.textContent : ''));
  }

  function fetchUsdKrw(force) {
    var now = Date.now();
    if (!force && fxCache.rate && (now - fxCache.at) < FX_TTL_MS) return Promise.resolve(fxCache.rate);
    if (fxCache.promise) return fxCache.promise;
    var url = 'https://api.stock.naver.com/marketindex/exchange/FX_USDKRW';
    fxCache.promise = nativeFetch(url).then(function (text) {
      var j = JSON.parse(text);
      var ex = j.exchangeInfo || {};
      var raw = String(ex.closePrice || '').replace(/,/g, '').trim();
      var rate = Number(raw);
      if (!isFinite(rate) || rate <= 0) throw new Error('환율 데이터 없음');
      var chg = num(ex.fluctuations);
      var rat = num(ex.fluctuationsRatio);
      var dir = (ex.fluctuationsType && ex.fluctuationsType.name) || (chg > 0 ? 'RISING' : chg < 0 ? 'FALLING' : 'EVEN');
      fxCache.rate = rate;
      fxCache.at = Date.now();
      fxCache.promise = null;
      fxQuote = { rate: rate, change: chg, ratio: rat, dir: dir, tradedAt: ex.localTradedAt || '', at: Date.now() };
      renderFxBadge();
      renderPaper();
      updateTradeUI();
      syncWidgetDataNative(true);   // 📱 v1.10.0: 환율 반영 — 위젯 모의투자 손익 갱신
      if (currentMarket === 'US' && isDetailActive()) updateDetailQuote();
      return rate;
    }, function () { fxCache.promise = null; return fxCache.rate; });
    return fxCache.promise;
  }

  function buildVerdict(a, lv) {
    if (!a || !a.ok || !lv) return null;
    var score = num(a.score) || 0;
    var tone, label, headline;
    if (score >= 2) {
      tone = 'up'; label = '매수 검토 가능'; headline = '지금은 매수를 검토해 봐도 괜찮아 보여요.';
    } else if (score <= -2) {
      tone = 'down'; label = '매수 보류'; headline = '지금은 매수보다 지켜보는 쪽이 안전해 보여요.';
    } else {
      tone = 'flat'; label = '관망'; headline = '방향을 조금 더 지켜보는 게 좋아 보여요.';
    }
    var last = a.lastClose;
    var goal = lv.sell.t1.price;
    var goal2 = lv.sell.t2.price;
    var stop = lv.sell.stop.price;
    var goalPct = last ? roundTo((goal - last) / last * 100, 1) : 0;
    var goal2Pct = last ? roundTo((goal2 - last) / last * 100, 1) : 0;
    var rnd = function (v) { return v == null ? null : (isUS() ? roundTo(v, 2) : Math.round(v)); };
    var line = '1차 목표 ' + fmtMoney(goal) + '(+' + Math.abs(goalPct).toFixed(1) + '%) · 2차 목표 ' +
      fmtMoney(goal2) + '(+' + Math.abs(goal2Pct).toFixed(1) + '%) · 손절 참고 ' + fmtMoney(stop);
    return {
      tone: tone, label: label, headline: headline,
      now: rnd(last), goal: rnd(goal), goalPct: goalPct,
      goal2: rnd(goal2), goal2Pct: goal2Pct, stop: rnd(stop),
      line: line
    };
  }

  function hideVerdictPanel() {
    var sec = document.getElementById('secVerdict');
    if (sec) sec.classList.add('hidden');
    var body = document.getElementById('verdictBody');
    if (body) body.innerHTML = '';
  }

  function renderVerdictPanel() {
    var sec = document.getElementById('secVerdict');
    var body = document.getElementById('verdictBody');
    if (!sec || !body || !currentCode) { if (sec) sec.classList.add('hidden'); return; }
    var e = dailyCache[currentCode];
    if (!e || !e.analysis || !e.analysis.ok) { hideVerdictPanel(); return; }
    var lv = getLevelsFor(currentCode);
    var v = buildVerdict(e.analysis, lv);
    if (!v) { hideVerdictPanel(); return; }
    sec.classList.remove('hidden');
    body.innerHTML =
      '<div class="v-head"><span id="vBadge" class="v-badge ' + v.tone + '">' + esc(v.label) + '</span>' +
        '<span id="vHeadline" class="v-headline">' + esc(v.headline) + '</span></div>' +
      '<div class="v-path">' +
        '<div class="v-node now"><div class="v-label">현재</div><div id="vNow" class="v-val">' + fmtMoney(v.now) + '</div></div>' +
        '<div id="vArrow" class="v-arrow">' + (v.tone === 'down' ? '↓' : '→') + '</div>' +
        '<div id="vGoalNode" class="v-node goal' + (v.tone === 'down' ? ' mute' : '') + '">' +
          '<div class="v-label">1차 목표</div><div id="vGoal" class="v-val">' + fmtMoney(v.goal) + '</div>' +
          '<div id="vGoalPct" class="v-sub">+' + Math.abs(v.goalPct || 0).toFixed(1) + '% · 2차 ' + fmtMoney(v.goal2 || v.goal) + '</div>' +
        '</div>' +
      '</div>' +
      '<div id="vLine" class="v-line">' + esc(v.line || '') + '</div>';
  }

  function toInvestorInt(v) {
    var n = Number(String(v == null ? '' : v).replace(/,/g, '').replace(/%/g, '').trim());
    return isFinite(n) ? Math.round(n) : 0;
  }
  function toInvestorFloat(v) {
    var s = String(v == null ? '' : v).replace(/[%,]/g, '').trim();
    if (!s) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function parseInvestorTrend(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    var items = (j && Array.isArray(j.items)) ? j.items : [];
    if (!items.length) return null;
    var days = [];
    items.slice(0, 5).forEach(function (it) {
      if (!it) return;
      var buy = 0, sell = 0;
      ['krx', 'nxt'].forEach(function (mk) {
        var seg = it[mk] || {};
        buy += toInvestorInt(seg.foreignBuyVolume);
        sell += toInvestorInt(seg.foreignSellVolume);
      });
      var total = buy + sell;
      var buyPct = total ? roundTo(buy / total * 100, 1) : 0;
      var sellPct = total ? roundTo(100 - buyPct, 1) : 0;
      var rawDate = String(it.localTradedAt || '').slice(0, 10);
      days.push({
        date: rawDate ? rawDate.replace(/-/g, '.') : '',
        buy: buy, sell: sell, net: buy - sell,
        buyPct: buyPct, sellPct: sellPct,
        hold: toInvestorFloat(it.foreignHoldingRatio)
      });
    });
    if (!days.length) return null;
    return { latest: days[0], days: days };
  }

  function hideForeignSection() {
    foreignFlow.seq++;
    foreignFlow.data = null;
    var sec = document.getElementById('secForeign');
    if (sec) sec.classList.add('hidden');
    var body = document.getElementById('foreignBody');
    if (body) body.innerHTML = '';
  }

  function renderForeignInvestor(data) {
    var sec = document.getElementById('secForeign');
    var body = document.getElementById('foreignBody');
    if (!sec || !body) return;
    if (isUS() || !data || !data.latest || !data.days || !data.days.length) {
      if (sec) sec.classList.add('hidden');
      if (body) body.innerHTML = '';
      return;
    }
    sec.classList.remove('hidden');
    var L = data.latest;
    var holdTxt = L.hold != null ? L.hold.toFixed(2) + '%' : '-';
    var net = L.net || 0;
    var netCls = net > 0 ? 'up' : net < 0 ? 'down' : 'flat';
    var netSigned = (net > 0 ? '+' : net < 0 ? '-' : '') + fmtNum(Math.abs(net)) + '주';
    var netState = net > 0 ? '순매수 우위' : net < 0 ? '순매도 우위' : '균형';
    var rows = data.days.map(function (d) {
      var n = d.net || 0;
      var cls = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
      var sign = n > 0 ? '+' : n < 0 ? '-' : '';
      return '<div class="foreign-day"><span class="fd-date">' + esc(d.date) + '</span>' +
        '<span class="fd-hold">보유율 ' + (d.hold != null ? d.hold.toFixed(2) + '%' : '-') + '</span>' +
        '<span class="fd-net ' + cls + '">' + sign + fmtNum(Math.abs(n)) + '주</span></div>';
    }).join('');
    body.innerHTML =
      '<div class="foreign-meta">' + esc(L.date) + ' 거래일 기준 · KRX+NXT 합산 · 외국인 보유율 ' + esc(holdTxt) + '</div>' +
      '<div class="foreign-bar"><div class="fbuy" style="width:' + L.buyPct + '%"></div>' +
        '<div class="fsell" style="width:' + L.sellPct + '%"></div></div>' +
      '<div class="foreign-cols">' +
        '<div class="foreign-col buy"><div class="flabel">매수</div><div id="foreignBuy" class="fval">' +
          fmtNum(L.buy) + '주 (' + L.buyPct.toFixed(1) + '%)</div></div>' +
        '<div class="foreign-col sell"><div class="flabel">매도</div><div id="foreignSell" class="fval">' +
          fmtNum(L.sell) + '주 (' + L.sellPct.toFixed(1) + '%)</div></div>' +
      '</div>' +
      '<div id="foreignNet" class="foreign-net ' + netCls + '">순매수 ' + netSigned + ' (' + netState + ')</div>' +
      '<details class="foreign-days"><summary>최근 ' + data.days.length + '거래일 보기</summary>' + rows + '</details>';
  }

  function loadForeignInvestor(code) {
    if (isUS() || currentMarket !== 'KR' || !code) { hideForeignSection(); return Promise.resolve(null); }
    var seq = ++foreignFlow.seq;
    var epoch = stateEpoch;
    foreignFlow.code = code; foreignFlow.status = 'loading'; foreignFlow.data = null;
    var sec = document.getElementById('secForeign');
    if (sec) sec.classList.remove('hidden');
    var body = document.getElementById('foreignBody');
    if (body) body.innerHTML = '<div class="muted pad">외국인 투자자 동향을 불러오는 중…</div>';
    var url = 'https://stock.naver.com/api/stockSecurity/investor-trend/v2/domestic/' +
      encodeURIComponent(code) + '?exchangeType=all&size=5';
    return nativeFetch(url).then(function (text) {
      if (seq !== foreignFlow.seq || epoch !== stateEpoch || currentCode !== code) return null;
      var data = parseInvestorTrend(text);
      foreignFlow.data = data;
      foreignFlow.status = data ? 'ready' : 'empty';
      renderForeignInvestor(data);
      return data;
    }, function () {
      if (seq !== foreignFlow.seq || epoch !== stateEpoch || currentCode !== code) return null;
      foreignFlow.data = null; foreignFlow.status = 'empty';
      renderForeignInvestor(null);
      return null;
    });
  }

  function updateDetailHeader() {
    if (!currentCode) return;
    var q = quotes[currentCode];
    var b = usBasicCache && usBasicCache[currentCode];
    document.getElementById('dName').textContent = detailName();
    document.getElementById('dCode').textContent = '· ' + currentCode;
    document.getElementById('dMarket').textContent = (q && q.marketName) || (b && b.marketName) || (detailFallback && detailFallback.market) || '';
  }

  function updateDetailQuote() {
    if (!currentCode) return;
    updateDetailHeader();
    var q = quotes[currentCode];
    var pEl = document.getElementById('dPrice');
    var unitEl = document.getElementById('dPriceUnit');
    var chEl = document.getElementById('dChange');
    var pill = document.getElementById('dStatusText');
    if (!q) {
      pEl.textContent = '—'; pEl.className = 'flat';
      if (unitEl) { unitEl.textContent = isUS() ? '' : '원'; unitEl.className = 'unit'; }
      chEl.textContent = ''; chEl.className = '';
      updateTradeUI();
      return;
    }
    if (isUS()) {
      pEl.textContent = fmtUsd(q.price);
      if (unitEl) {
        if (fxCache.rate && q.price != null) {
          unitEl.textContent = '≈ ' + fmtNum(Math.round(q.price * fxCache.rate)) + '원';
          unitEl.className = 'unit krw';
        } else {
          unitEl.textContent = '';
          unitEl.className = 'unit';
        }
      }
    } else {
      pEl.textContent = fmtNum(q.price);
      if (unitEl) { unitEl.textContent = '원'; unitEl.className = 'unit'; }
    }
    pEl.className = dirClass(q);
    chEl.textContent = arrow(q) + ' ' + fmtChangeMoney(q.change) + ' (' + signedPct(q.ratio) + ')';
    chEl.className = dirClass(q);
    var st = marketState(q);
    pill.textContent = st.text;
    pill.className = 'status-pill ' + st.cls;
    document.getElementById('dTradedAt').textContent = q.tradedAt ? ('최종 체결 ' + fmtLocalTradedAt(q.tradedAt)) : '';

    var prevClose = (q.price != null && q.change != null) ? (q.price - q.change) : null;
    var cmp = function (v) {
      if (v == null || prevClose == null) return '';
      return v > prevClose ? 'up' : v < prevClose ? 'down' : 'flat';
    };
    document.getElementById('dStats').innerHTML = [
      statHtml('시가', q.open != null ? fmtMoney(q.open) : '—', cmp(q.open)),
      statHtml('고가', q.high != null ? fmtMoney(q.high) : '—', cmp(q.high)),
      statHtml('저가', q.low != null ? fmtMoney(q.low) : '—', cmp(q.low)),
      statHtml('전일 종가', prevClose != null ? fmtMoney(prevClose) : '—', ''),
      statHtml('거래량', fmtVolume(q.volume), ''),
      statHtml('거래대금', q.valueText || '—', '')
    ].join('');
    updateTradeUI();
  }

  function setTfTabs(tf) {
    var btns = document.querySelectorAll('#tfTabs .tf');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-tf') === tf);
    }
    var sub = document.getElementById('chartTfSub');
    if (sub) sub.textContent = TF_CONFIG[tf].label;
    updateChartStyleBtn();   // 📈 v2.2.0: 분봉일 때만 선 ↔ 캔들 전환 버튼 표시
  }

  function showChartMessage(msg) {
    chartState = null;
    var canvas = document.getElementById('chart');
    var wrap = document.getElementById('chartWrap');
    var W = Math.max(240, Math.floor(wrap.clientWidth || 320));
    var H = CHART_H;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = isLightTheme() ? '#6B7684' : '#7F8B99';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg, W / 2, H / 2);
    document.getElementById('chartInfo').textContent = msg;
    document.getElementById('maLegend').innerHTML = '';
    document.getElementById('levelsLegend').innerHTML = '';
  }

  /* ---------- 💼 모의투자 ---------- */
  function loadPaper() {
    var p = null;
    try {
      var raw = storage.get(PAPER_KEY);
      if (raw) p = JSON.parse(raw);
    } catch (e) {}
    if (p && isFinite(Number(p.cash)) && Array.isArray(p.holdings)) {
      paper = {
        cash: Math.max(0, Number(p.cash)),
        principal: isFinite(Number(p.principal)) && Number(p.principal) >= 0 ? Number(p.principal) : PAPER_START,
        holdings: p.holdings.filter(function (h) {
          return h && h.code && isFinite(Number(h.qty)) && Number(h.qty) > 0 && isFinite(Number(h.avg)) && Number(h.avg) >= 0;
        }).map(function (h) {
          return {
            code: String(h.code).toUpperCase(), name: String(h.name || h.code),
            market: String(h.market || ''), ccy: h.ccy === 'USD' ? 'USD' : 'KRW',
            qty: Math.round(Number(h.qty)), avg: Number(h.avg)
          };
        })
      };
    } else {
      paper = { cash: PAPER_START, principal: PAPER_START, holdings: [] };
    }
  }

  function savePaper() {
    storage.set(PAPER_KEY, JSON.stringify(paper));
    syncWidgetDataNative(true);   // 📱 v1.10.0: 모의투자 보유 종목/현금/원금 → 위젯 즉시 갱신
    scheduleCloudSave();          // 🔐 v2.0.5: 모의투자 매수/매도/충전/초기화 → 클라우드 자동 저장
  }

  /* ---------- 📜 주식 거래내역 저장 (v1.5.9) ----------
   * executePaperTrade(ctx) 에서 매수·매도가 실제로 체결될 때마다 1건씩 저장한다.
   * 저장 키 antcave_paper_history_v1 · 최근 200건 유지 · 오래된 순(배열 끝이 최신). */
  function normalizePaperHistoryRecord(r) {
    var us = r && r.market === 'us';
    var side = r.side === 'sell' ? 'sell' : 'buy';
    var qty = Math.round(Number(r.qty));
    var priceKrw = Number(r.priceKrw);
    var avgBuyKrw = r.avgBuyKrw == null ? null : Number(r.avgBuyKrw);
    // v1.9.0: 매도 체결 기록에 실현손익(realizedPnl)을 저장 — 기존 기록은 pnlKrw 를 호환해 읽고,
    //   둘 다 없는 오래된 매도 기록은 매수 평단·매도가·수량으로 안전하게 계산한다(계산 불가면 null 로 두고 통계에서 제외).
    var pnlRaw = (r.realizedPnl != null) ? r.realizedPnl : r.pnlKrw;
    var pnl = (pnlRaw != null && isFinite(Number(pnlRaw))) ? Number(pnlRaw) : null;
    if (side === 'sell' && pnl == null && isFinite(priceKrw) && avgBuyKrw != null && isFinite(avgBuyKrw) && isFinite(qty)) {
      pnl = (priceKrw - avgBuyKrw) * qty;
    }
    var roi = (r.roiPct != null && isFinite(Number(r.roiPct))) ? Number(r.roiPct) : null;
    // 💸 v1.10.0: 수수료·세금 (기존 기록에는 없음 → 0) — 실현손익에도 반영
    var feeKrw = (r.feeKrw != null && isFinite(Number(r.feeKrw))) ? Math.max(0, Number(r.feeKrw)) : 0;
    var taxKrw = (r.taxKrw != null && isFinite(Number(r.taxKrw))) ? Math.max(0, Number(r.taxKrw)) : 0;
    var feeLocal = (r.feeLocal != null && isFinite(Number(r.feeLocal))) ? Math.max(0, Number(r.feeLocal)) : 0;
    var taxLocal = (r.taxLocal != null && isFinite(Number(r.taxLocal))) ? Math.max(0, Number(r.taxLocal)) : 0;
    if (side === 'sell' && pnl == null && isFinite(priceKrw) && avgBuyKrw != null && isFinite(avgBuyKrw) && isFinite(qty)) {
      pnl = (priceKrw - avgBuyKrw) * qty - feeKrw - taxKrw;
    }
    if (side === 'sell' && roi == null && pnl != null && avgBuyKrw != null && isFinite(avgBuyKrw) && qty > 0 && avgBuyKrw * qty > 0) {
      roi = pnl / (avgBuyKrw * qty) * 100;
    }
    return {
      ts: Number(r.ts),
      market: us ? 'us' : 'kr',
      exchangeLabel: String(r.exchangeLabel || (us ? '미국주식' : '국내주식')),
      code: String(r.code || '').toUpperCase(),
      name: String(r.name || r.code || ''),
      side: side,
      qty: qty,
      priceKrw: priceKrw,
      priceLocal: r.priceLocal == null ? null : Number(r.priceLocal),
      avgBuyKrw: avgBuyKrw,
      avgBuyLocal: r.avgBuyLocal == null ? null : Number(r.avgBuyLocal),
      totalKrw: Number(r.totalKrw),
      totalLocal: r.totalLocal == null ? null : Number(r.totalLocal),
      feeKrw: feeKrw,
      taxKrw: taxKrw,
      feeLocal: feeLocal,
      taxLocal: taxLocal,
      reserved: !!r.reserved,
      orderKind: r.orderKind ? String(r.orderKind) : null,
      pnlKrw: pnl,
      realizedPnl: side === 'sell' ? pnl : null,
      roiPct: side === 'sell' ? roi : null
    };
  }

  // v1.9.0: 거래내역 1건의 실현손익(매도만) — realizedPnl → pnlKrw → (매도가-매수평단)×수량 순으로 안전하게 계산
  function paperRecordRealizedPnl(r) {
    if (!r || r.side !== 'sell') return null;
    var raw = (r.realizedPnl != null) ? r.realizedPnl : r.pnlKrw;
    if (raw != null && isFinite(Number(raw))) return Number(raw);
    var price = Number(r.priceKrw), avg = r.avgBuyKrw == null ? null : Number(r.avgBuyKrw), qty = Number(r.qty);
    if (isFinite(price) && avg != null && isFinite(avg) && isFinite(qty)) {
      return (price - avg) * qty - (Number(r.feeKrw) || 0) - (Number(r.taxKrw) || 0);
    }
    return null;
  }

  function loadPaperHistory() {
    var arr = [];
    try {
      var raw = storage.get(PAPER_HISTORY_KEY);
      if (raw) arr = JSON.parse(raw);
    } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    paperHistory = arr.filter(function (r) {
      return r && isFinite(Number(r.ts)) && r.code && (r.side === 'buy' || r.side === 'sell') && isFinite(Number(r.qty));
    }).map(normalizePaperHistoryRecord).slice(-PAPER_HISTORY_MAX);
  }

  function savePaperHistory() {
    if (paperHistory.length > PAPER_HISTORY_MAX) paperHistory = paperHistory.slice(-PAPER_HISTORY_MAX);
    storage.set(PAPER_HISTORY_KEY, JSON.stringify(paperHistory));
    scheduleCloudSave();          // 🔐 v2.0.5: 거래내역 변경 → 클라우드 자동 저장
  }

  function clearPaperHistory() {
    paperHistory = [];
    savePaperHistory();
  }

  // 실제 체결 1건을 거래내역에 추가 (최근 200건 유지)
  function recordPaperHistory(rec) {
    paperHistory.push(normalizePaperHistoryRecord(rec));
    if (paperHistory.length > PAPER_HISTORY_MAX) paperHistory = paperHistory.slice(-PAPER_HISTORY_MAX);
    savePaperHistory();
  }

  function findHolding(code) {
    for (var i = 0; i < paper.holdings.length; i++) {
      if (paper.holdings[i].code === code) return paper.holdings[i];
    }
    return null;
  }

  // v1.9.0: 보유 종목 평균 매수가 (저장 필드 avg · 호환을 위해 avgPrice 도 읽는다)
  function holdingAvgPrice(h) {
    if (!h) return null;
    var v = (h.avg != null) ? h.avg : h.avgPrice;
    var n = num(v);
    return (n != null && isFinite(n)) ? n : null;
  }

  function paperQuoteFor(code) {
    return paperQuotes[code] || quotes[code] || null;
  }

  function paperKrwRate(ccy) {
    if (ccy === 'USD') return fxCache.rate || 0;
    return 1;
  }

  function paperHoldingValueKrw(h) {
    var q = paperQuoteFor(h.code);
    var price = (q && q.price != null) ? q.price : h.avg;
    return price * h.qty * paperKrwRate(h.ccy);
  }

  // 평가손익 표시: +12,300원 (+2.45%) / -5,400원 (-1.10%) / 0원 (0.00%)
  function fmtPaperPl(diff, pp) {
    var r = Math.round(diff);
    if (r === 0) return '0원 (0.00%)';
    var p = Math.abs(pp) < 0.005 ? 0 : pp;
    return (r > 0 ? '+' : '') + fmtNum(r) + '원 (' + (p > 0 ? '+' : '') + p.toFixed(2) + '%)';
  }

  function paperMarketOf(h) { return h.ccy === 'USD' ? 'US' : 'KR'; }

  /* ---------- 💸 v1.10.0 → v2.0.8: 모의투자 수수료·세금 반영 (항상 ON 고정) ----------
   *  - v2.0.8: 왼쪽 ☰ 드로어 `💸 모의투자 수수료·세금 반영` 행·스위치(#btnDrawerPaperFee) 제거
   *            저장된 stockchart.paper_fee.v1(OFF 포함) 값은 무시하고 항상 반영한다.
   *  - 국내: 매수 수수료 0.015% · 매도 수수료 0.015% + 거래세 0.18% (매도 총 0.195%)
   *  - 미국: 매수·매도 각 0.25% (달러 기준 계산 → 원화 환산 반영) */
  function normalizePaperFee(v) {
    if (v === true || v === 1) return true;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    return s === 'on' || s === '1' || s === 'true' || s === 'yes';
  }

  function loadPaperFeeSetting() {
    /* 💸 v2.0.8: 수수료·세금 반영은 항상 ON 고정 — 저장된 OFF(stockchart.paper_fee.v1) 값이 있어도 무시한다 */
    paperFeeEnabled = true;
    renderPaperFeeUI();
    return paperFeeEnabled;
  }

  function renderPaperFeeUI() {
    /* 💸 v2.0.8: 드로어의 모의투자 수수료·세금 반영 행/토글(#btnDrawerPaperFee)이 제거되어 표시할 UI가 없다 */
  }

  function setPaperFeeEnabled() {
    /* 💸 v2.0.8: 항상 ON 고정 — OFF 요청은 무시하고 반영 상태를 유지한다 */
    paperFeeEnabled = true;
    if (currentCode) updateTradeUI();
    return true;
  }

  function togglePaperFee() { return setPaperFeeEnabled(true); }

  // 주문 금액에 대한 수수료·세금 — paperFeeEnabled 가 OFF 면 모두 0 (기존 동작과 동일)
  //  amtLocal: 시장 통화 주문 금액 · amtKrw: 원화 환산 주문 금액 · rate: USD/KRW (국내는 1)
  function calcPaperFee(us, side, amtLocal, amtKrw, rate) {
    if (!paperFeeEnabled) {
      return { enabled: false, feeLocal: 0, taxLocal: 0, feeKrw: 0, taxKrw: 0, totalKrw: 0 };
    }
    var r = (rate == null || !isFinite(rate)) ? 1 : rate;
    if (us) {
      var feeLocal = amtLocal * US_PAPER_FEE_RATE;            // 달러 기준 0.25%
      var feeKrw = Math.round(feeLocal * r);
      return { enabled: true, feeLocal: feeLocal, taxLocal: 0, feeKrw: feeKrw, taxKrw: 0, totalKrw: feeKrw };
    }
    var kfee = Math.round(amtKrw * KR_PAPER_FEE_RATE);        // 0.015%
    var ktax = side === 'sell' ? Math.round(amtKrw * KR_PAPER_TAX_RATE) : 0;   // 0.18%
    return { enabled: true, feeLocal: kfee, taxLocal: ktax, feeKrw: kfee, taxKrw: ktax, totalKrw: kfee + ktax };
  }

  // 예약 매수 주문이 묶어 두는 현금 (수수료 반영 시 매수 수수료 포함)
  function reservedBuyOrderFeeKrw(o) {
    if (!paperFeeEnabled || !o || o.side !== 'buy') return 0;
    var amt = Number(o.amtKrw) || 0;
    return o.market === 'US' ? Math.round(amt * US_PAPER_FEE_RATE) : Math.round(amt * KR_PAPER_FEE_RATE);
  }

  function fmtPaperFeeText(us, side, fee) {
    if (!fee || !fee.enabled) return '';
    var feeLocalTxt = us ? fmtUsd(fee.feeLocal) + ' (≈ ' + fmtNum(Math.round(fee.feeKrw)) + '원)' : fmtNum(Math.round(fee.feeKrw)) + '원';
    if (side === 'sell' && fee.taxKrw > 0) {
      return '수수료 ' + fmtNum(Math.round(fee.feeKrw)) + '원 + 거래세 ' + fmtNum(Math.round(fee.taxKrw)) + '원 = ' + fmtNum(Math.round(fee.totalKrw)) + '원';
    }
    return feeLocalTxt;
  }

  function fmtPaperFeeShort(us, side, fee) {
    if (!fee || !fee.enabled) return '';
    if (us) return fmtUsd(fee.feeLocal) + ' (≈ ' + fmtNum(Math.round(fee.feeKrw)) + '원)';
    if (side === 'sell' && fee.taxKrw > 0) return fmtNum(Math.round(fee.totalKrw)) + '원 (수수료 ' + fmtNum(Math.round(fee.feeKrw)) + ' + 거래세 ' + fmtNum(Math.round(fee.taxKrw)) + ')';
    return fmtNum(Math.round(fee.feeKrw)) + '원';
  }

  // #tradeCost 아래 수수료·세금 안내 줄 (ON 일 때만)
  function tradeFeeHtml(us, side, amtLocal, amtKrw, rate) {
    if (!paperFeeEnabled) return '';
    var bf = calcPaperFee(us, 'buy', amtLocal, amtKrw, rate);
    var sf = calcPaperFee(us, 'sell', amtLocal, amtKrw, rate);
    var buyTotal = amtKrw + bf.totalKrw;
    var sellNet = amtKrw - sf.totalKrw;
    return '<div class="trade-fee-line">💸 수수료·세금 반영 · 매수 총 <b>' + fmtNum(Math.round(buyTotal)) + '원</b> (수수료 ' +
      fmtPaperFeeShort(us, 'buy', bf) + ') · 매도 실수령 <b>' + fmtNum(Math.round(sellNet)) + '원</b> (' + fmtPaperFeeShort(us, 'sell', sf) + ')</div>';
  }

  // 국장 + 미장 전체 합산 투자 손익 (현재 시장 버튼과 무관하게 항상 모의투자 화면 맨 위에 표시)
  function paperTotalSummary() {
    var cost = 0, val = 0;
    var m = { KR: { cost: 0, val: 0, n: 0 }, US: { cost: 0, val: 0, n: 0 } };
    paper.holdings.forEach(function (h) {
      var rate = paperKrwRate(h.ccy);
      var c = h.avg * h.qty * rate;
      var v = paperHoldingValueKrw(h);
      cost += c; val += v;
      var k = paperMarketOf(h);
      m[k].cost += c; m[k].val += v; m[k].n += 1;
    });
    var diff = val - cost;
    var pct = cost > 0 ? diff / cost * 100 : 0;
    return { cost: cost, val: val, diff: diff, pct: pct, kr: m.KR, us: m.US, count: paper.holdings.length };
  }

  // 시장별 손익 보조 줄 표시: +39,000원 / -12,500원 / 0원
  function fmtPaperSignedWon(diff) {
    var r = Math.round(diff);
    if (r === 0) return '0원';
    return (r > 0 ? '+' : '') + fmtNum(r) + '원';
  }

  // v1.6.2: 손익 금액을 일상 물가·시세로 환산한 재치 한 줄 배지 (총 투자 손익률 카드 아래쪽 · 절댓값 기준)
  //   0원 → "아직 본전이에요 (수익 대기 중)" · 플러스 → "벌었어요!" (빨강) · 마이너스 → "잃었어요..." (파랑)
  //   ☕ 아메리카노(<10,000 · 5,000원) → 🍲 국밥(<20,000 · 10,000원) → 🍗 치킨(<50,000 · 20,000원) → 🥩 삼겹살 회식(<100,000 · 50,000원)
  //   → 👟 운동화(<300,000 · 100,000원) → 🎧 에어팟(<1,000,000 · 300,000원) → 📺 TV(<1,500,000 · 1,000,000원) → 📱 아이폰(<5,000,000 · 1,500,000원)
  //   → ✈️ 유럽 여행(<10,000,000 · 5,000,000원) → ⌚ 명품 시계(<35,000,000 · 10,000,000원) → 🚗 중형차(<100,000,000 · 35,000,000원)
  //   → 🚙 수입차(<1,000,000,000 · 100,000,000원) → 🏠 아파트(>=1,000,000,000 · 1,000,000,000원)
  var PAPER_FUN_TIERS = [
    { min: 1000000000, unit: 1000000000, emoji: '🏠', label: '아파트', suffix: '채' },
    { min: 100000000, unit: 100000000, emoji: '🚙', label: '수입차', suffix: '대' },
    { min: 35000000, unit: 35000000, emoji: '🚗', label: '중형차', suffix: '대' },
    { min: 10000000, unit: 10000000, emoji: '⌚', label: '명품 시계', suffix: '개' },
    { min: 5000000, unit: 5000000, emoji: '✈️', label: '유럽 여행', suffix: '번' },
    { min: 1500000, unit: 1500000, emoji: '📱', label: '아이폰', suffix: '대' },
    { min: 1000000, unit: 1000000, emoji: '📺', label: 'TV', suffix: '대' },
    { min: 300000, unit: 300000, emoji: '🎧', label: '에어팟', suffix: '개' },
    { min: 100000, unit: 100000, emoji: '👟', label: '운동화', suffix: '켤레' },
    { min: 50000, unit: 50000, emoji: '🥩', label: '삼겹살 회식', suffix: '번' },
    { min: 20000, unit: 20000, emoji: '🍗', label: '치킨', suffix: '마리' },
    { min: 10000, unit: 10000, emoji: '🍲', label: '국밥', suffix: '그릇' },
    { min: 1, unit: 5000, emoji: '☕', label: '아메리카노', suffix: '잔' }
  ];
  var PAPER_FUN_BREAK_EVEN = '☕ 아직 본전이에요 (수익 대기 중)';

  function paperFunBadge(diff) {
    var r = Math.round(Number(diff) || 0);
    if (r === 0) {
      return { dir: 'flat', emoji: '☕', item: '아직 본전이에요', count: 0, unit: 0, verb: '', suffix: '', text: PAPER_FUN_BREAK_EVEN };
    }
    var abs = Math.abs(r);
    var dir = r > 0 ? 'up' : 'down';
    var tier = PAPER_FUN_TIERS[PAPER_FUN_TIERS.length - 1];
    for (var i = 0; i < PAPER_FUN_TIERS.length; i++) {
      if (abs >= PAPER_FUN_TIERS[i].min) { tier = PAPER_FUN_TIERS[i]; break; }
    }
    var n = Math.floor(abs / tier.unit);
    if (n < 1) n = 1;   // 단가보다 작은 금액도 최소 1개(잔)로 표시
    var verb = dir === 'up' ? '벌었어요!' : '잃었어요...';
    return {
      dir: dir, emoji: tier.emoji, item: tier.label, count: n, unit: tier.unit, verb: verb, suffix: tier.suffix,
      text: tier.emoji + ' ' + tier.label + ' ' + fmtNum(n) + tier.suffix + ' ' + verb + ' · ' + fmtNum(tier.unit) + '원 기준'
    };
  }

  // #paperTotalSummaryCard — 국장·미장 합산 총 투자금·총 평가금·평가손익·수익률 + 국장/미장 보조 줄
  function renderPaperTotalSummary() {
    var card = document.getElementById('paperTotalSummaryCard');
    if (!card) return;
    var s = paperTotalSummary();
    var plEl = document.getElementById('ptcPl');
    var costEl = document.getElementById('ptcCost');
    var valEl = document.getElementById('ptcVal');
    var mkEl = document.getElementById('ptcMarkets');
    var dr = Math.round(s.diff);
    var dir = dr > 0 ? 'up' : dr < 0 ? 'down' : 'flat';
    if (costEl) costEl.textContent = fmtNum(Math.round(s.cost)) + '원';
    if (valEl) valEl.textContent = fmtNum(Math.round(s.val)) + '원';
    if (plEl) {
      plEl.className = 'ptc-pl ' + dir;
      plEl.textContent = s.count ? fmtPaperPl(s.diff, s.pct) : '보유 종목 없음 · 0원 (0.00%)';
    }
    if (mkEl) {
      var parts = [];
      if (s.kr.n) parts.push('국장 ' + fmtPaperSignedWon(s.kr.val - s.kr.cost));
      if (s.us.n) parts.push('미장 ' + fmtPaperSignedWon(s.us.val - s.us.cost));
      mkEl.textContent = parts.join(' · ');
      mkEl.style.display = parts.length ? '' : 'none';
    }
    var funEl = document.getElementById('ptcFunBadge');
    if (funEl) {
      var fb = paperFunBadge(s.diff);   // v1.6.2: 일상 물가·시세 환산 재치 배지
      funEl.className = 'ptc-fun-badge ' + fb.dir;
      funEl.textContent = fb.text;
    }
  }

  // 보유 종목 시장 배지 라벨: 코스피 / 코스닥 / 나스닥 / 뉴욕 / 아멕스 (없으면 미국주식/국내주식)
  function normalizePaperMarketLabel(h) {
    var q = h ? paperQuoteFor(h.code) : null;
    var raw = [];
    if (h && h.market) raw.push(String(h.market));
    if (q) {
      if (q.marketName) raw.push(String(q.marketName));
      if (q.exchangeCode) raw.push(String(q.exchangeCode));
      if (q.market) raw.push(String(q.market));
    }
    var s = raw.join(' ').toUpperCase();
    if (s.trim()) {
      if (/코스닥|KOSDAQ/.test(s)) return '코스닥';
      if (/코스피|KOSPI|유가증권/.test(s)) return '코스피';
      if (/나스닥|NASDAQ|\bNSQ\b/.test(s)) return '나스닥';
      if (/뉴욕|NYSE|\bNYE\b|\bNYS\b/.test(s)) return '뉴욕';
      if (/아멕스|아메리칸|AMEX|\bAMX\b|\bASE\b/.test(s)) return '아멕스';
    }
    return (h && h.ccy === 'USD') ? '미국주식' : '국내주식';
  }

  /* ---------- 📜 주식 거래내역 카드 · 달력형 상세보기 모달 (v1.5.9) ---------- */
  // 거래내역용 거래소 라벨: 보유 종목과 같은 규칙(코스피/코스닥/나스닥/뉴욕/아멕스/미국주식/국내주식)
  function paperExchangeLabelFor(code, us, marketStr) {
    return normalizePaperMarketLabel({ code: code, market: marketStr || '', ccy: us ? 'USD' : 'KRW' });
  }

  // 체결 타임스탬프(ms) → 'YYYY-MM' (기기 로컬 시간 기준 달력 월)
  function paperHistoryMonthKey(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }

  // 'YYYY-MM' → '2026년 12월'
  function historyMonthLabel(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    if (!m) return '';
    return m[1] + '년 ' + Number(m[2]) + '월';
  }

  // 달 이동: shiftHistoryMonth('2026-12', -1) → '2026-11'
  function shiftHistoryMonth(key, delta) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
    var now = new Date();
    var y = m ? Number(m[1]) : now.getFullYear();
    var mo = m ? Number(m[2]) : (now.getMonth() + 1);
    var idx = y * 12 + (mo - 1) + (Number(delta) || 0);
    var ny = Math.floor(idx / 12), nmo = idx - ny * 12 + 1;
    return ny + '-' + pad2(nmo);
  }

  function currentHistoryMonthKey() {
    var now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1);
  }

  // 기본 표시 달: 이번 달에 거래가 있으면 이번 달, 없으면 가장 최근 거래가 있는 달, 거래가 없으면 이번 달
  function defaultHistoryMonth() {
    var cur = currentHistoryMonthKey();
    var hasCur = false, latest = '';
    paperHistory.forEach(function (r) {
      var k = paperHistoryMonthKey(r.ts);
      if (!k) return;
      if (k === cur) hasCur = true;
      if (k > latest) latest = k;
    });
    if (hasCur) return cur;
    return latest || cur;
  }

  // 전체 누적 실현 손익(매도 건만) + 거래 건수 통계
  function paperHistorySummary() {
    var buyCount = 0, sellCount = 0, realized = 0, winCount = 0, loseCount = 0, flatCount = 0, unknownCount = 0;
    paperHistory.forEach(function (r) {
      if (r.side === 'sell') {
        sellCount += 1;
        var p = paperRecordRealizedPnl(r);
        if (p == null) { unknownCount += 1; return; }   // v1.9.0: 실현손익 계산 불가(누락) 기록은 안전하게 제외
        realized += p;
        if (p > 0) winCount += 1; else if (p < 0) loseCount += 1; else flatCount += 1;
      } else {
        buyCount += 1;
      }
    });
    return { count: paperHistory.length, buyCount: buyCount, sellCount: sellCount,
      realized: realized, winCount: winCount, loseCount: loseCount, flatCount: flatCount, unknownCount: unknownCount };
  }

  /* ---------- 📊 v1.9.0: 매매 성과 리포트 (왼쪽 ☰ 드로어 `📊 매매 성과 리포트` → #paperReportModal 전용 상세 화면) ----------
   *  - 기간(전체 / 이번 달 / 최근 7일) · 시장(전체 / 🇰🇷 국내 / 🇺🇸 미국) 필터
   *  - 핵심 지표: 누적 실현손익(원화 합산) · 매도 기준 승률(%) · 익절/손절/본전 횟수 · 평균 수익 vs 평균 손실 · 손익비(Profit Factor)
   *  - 실현손익 추이 SVG 그래프 · 최고 수익/최대 손실 종목 · 종목별 상세 성과 · 최근 실현손익 체결 내역
   *  - #paperTab 에는 리포트 카드를 두지 않는다. */
  function normalizeReportPeriod(p) { return (p === 'month' || p === '7d') ? p : 'all'; }
  function normalizeReportMarket(m) { return (m === 'kr' || m === 'us') ? m : 'all'; }
  function paperReportRecordMarket(r) { return (r && r.market === 'us') ? 'us' : 'kr'; }

  function paperReportInPeriod(ts, period, nowMs) {
    nowMs = nowMs == null ? Date.now() : nowMs;
    if (period === 'month') return paperHistoryMonthKey(ts) === paperHistoryMonthKey(nowMs);
    if (period === '7d') return Number(ts) >= (nowMs - 7 * 24 * 3600 * 1000);
    return true;
  }

  function computePaperReport(opts) {
    opts = opts || {};
    var period = normalizeReportPeriod(opts.period || paperReportPeriod);
    var market = normalizeReportMarket(opts.market || paperReportMarket);
    var nowMs = Date.now();
    var sells = [], buys = [];
    paperHistory.forEach(function (r) {
      if (market !== 'all' && paperReportRecordMarket(r) !== market) return;
      if (!paperReportInPeriod(r.ts, period, nowMs)) return;
      if (r.side === 'sell') {
        var pnl = paperRecordRealizedPnl(r);
        if (pnl == null) return;   // 실현손익을 계산할 수 없는 누락 기록은 통계에서 안전하게 제외
        sells.push({ rec: r, pnl: pnl });
      } else {
        buys.push(r);
      }
    });
    var wins = 0, losses = 0, flats = 0, total = 0, grossProfit = 0, grossLoss = 0;
    sells.forEach(function (s) {
      total += s.pnl;
      if (s.pnl > 0) { wins += 1; grossProfit += s.pnl; }
      else if (s.pnl < 0) { losses += 1; grossLoss += s.pnl; }
      else flats += 1;
    });
    var decided = wins + losses;
    var winRate = decided > 0 ? (wins / decided * 100) : null;   // 매도 기준 승률 = 익절 ÷ (익절 + 손절)
    var avgWin = wins > 0 ? (grossProfit / wins) : null;
    var avgLoss = losses > 0 ? (grossLoss / losses) : null;
    var profitFactor = losses > 0 ? (grossProfit / Math.abs(grossLoss)) : (wins > 0 ? Infinity : null);

    var symMap = {}, order = [];
    sells.forEach(function (s) {
      var r = s.rec;
      var mk = paperReportRecordMarket(r);
      var code = String(r.code || '').toUpperCase();
      var key = mk + ':' + code;
      var sym = symMap[key];
      if (!sym) {
        sym = { key: key, code: code, name: r.name || code, market: mk, exchangeLabel: r.exchangeLabel || '',
          buyCount: 0, sellCount: 0, realized: 0, winCount: 0, lossCount: 0, flatCount: 0, winRate: null };
        symMap[key] = sym; order.push(sym);
      }
      sym.sellCount += 1;
      sym.realized += s.pnl;
      if (s.pnl > 0) sym.winCount += 1; else if (s.pnl < 0) sym.lossCount += 1; else sym.flatCount += 1;
    });
    buys.forEach(function (r) {
      var mk = paperReportRecordMarket(r);
      var key = mk + ':' + String(r.code || '').toUpperCase();
      if (symMap[key]) symMap[key].buyCount += 1;
    });
    order.forEach(function (sym) {
      var d = sym.winCount + sym.lossCount;
      sym.winRate = d > 0 ? (sym.winCount / d * 100) : null;
    });
    var bySymbol = order.slice().sort(function (a, b) { return b.realized - a.realized; });
    var bestSymbol = null, worstSymbol = null;
    bySymbol.forEach(function (sym) {
      if (sym.realized > 0 && (!bestSymbol || sym.realized > bestSymbol.realized)) bestSymbol = sym;
      if (sym.realized < 0 && (!worstSymbol || sym.realized < worstSymbol.realized)) worstSymbol = sym;
    });

    // 실현손익 추이 (오래된 순 → 누적선)
    var trend = [], cum = 0;
    sells.slice().sort(function (a, b) { return Number(a.rec.ts) - Number(b.rec.ts); }).forEach(function (s) {
      cum += s.pnl;
      trend.push({ ts: Number(s.rec.ts), name: s.rec.name || s.rec.code || '', market: paperReportRecordMarket(s.rec), pnl: s.pnl, cum: cum });
    });
    var recentTrades = sells.slice().sort(function (a, b) { return Number(b.rec.ts) - Number(a.rec.ts); }).slice(0, 20);

    // 이번 달 실현손익 — 기간 필터와 무관하게 시장 필터만 적용해 함께 보여 준다
    var monthPnl = 0, monthCount = 0;
    paperHistory.forEach(function (r) {
      if (r.side !== 'sell') return;
      if (market !== 'all' && paperReportRecordMarket(r) !== market) return;
      if (paperHistoryMonthKey(r.ts) !== paperHistoryMonthKey(nowMs)) return;
      var p = paperRecordRealizedPnl(r);
      if (p == null) return;
      monthPnl += p; monthCount += 1;
    });

    return {
      period: period, market: market,
      realized: total, tradeCount: sells.length, buyCount: buys.length,
      winCount: wins, lossCount: losses, flatCount: flats, winRate: winRate,
      avgWin: avgWin, avgLoss: avgLoss, grossProfit: grossProfit, grossLoss: grossLoss,
      profitFactor: profitFactor, bySymbol: bySymbol, bestSymbol: bestSymbol, worstSymbol: worstSymbol,
      trend: trend, recentTrades: recentTrades, monthPnl: monthPnl, monthCount: monthCount
    };
  }

  function prDirClass(v) { return v > 0 ? 'up' : v < 0 ? 'down' : 'flat'; }
  function prMarketFlag(market) { return market === 'us' ? '🇺🇸' : '🇰🇷'; }
  function prShortDate(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    return pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  function prPriceText(rec, localVal, krwVal) {
    var us = rec && rec.market === 'us';
    if (us) return localVal != null && isFinite(Number(localVal)) ? fmtUsd(localVal) + ' (≈ ' + fmtNum(Math.round(krwVal)) + '원)' : fmtNum(Math.round(krwVal)) + '원';
    return fmtNum(Math.round(krwVal)) + '원';
  }

  // 실현손익 추이 미니 그래프 — SVG 막대(건별 손익) + 누적선
  function paperReportTrendSvg(trend) {
    if (!trend || !trend.length) {
      return '<div class="pr-empty" id="prTrendEmpty">표시할 실현손익 추이가 없어요.<br>매도 체결이 생기면 누적 실현손익 그래프가 그려져요.</div>';
    }
    var pts = trend.length > 40 ? trend.slice(-40) : trend;
    var W = 320, H = 118, padL = 6, padR = 6, padT = 14, padB = 20;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    var maxAbs = 1, maxCum = 0, minCum = 0;
    pts.forEach(function (p) {
      if (Math.abs(p.pnl) > maxAbs) maxAbs = Math.abs(p.pnl);
      if (p.cum > maxCum) maxCum = p.cum;
      if (p.cum < minCum) minCum = p.cum;
    });
    var topVal = Math.max(maxAbs * 0.5, maxCum, 0);
    var botVal = Math.min(-maxAbs * 0.5, minCum, 0);
    if (topVal === botVal) { topVal = 1; botVal = -1; }
    var span = topVal - botVal;
    var zeroY = padT + (topVal / span) * plotH;
    var yCum = function (v) { return padT + ((topVal - v) / span) * plotH; };
    var n = pts.length;
    var slot = plotW / Math.max(1, n);
    var barW = Math.max(1.5, Math.min(8, slot * 0.55));
    var bars = '', linePts = [], lastX = padL, lastY = zeroY;
    pts.forEach(function (p, i) {
      var cx = padL + slot * (i + 0.5);
      var y = yCum(p.pnl);
      var bh = Math.max(1, Math.abs(y - zeroY));
      var yy = p.pnl >= 0 ? y : zeroY;
      bars += '<rect class="pr-trend-bar ' + prDirClass(p.pnl) + '" x="' + (cx - barW / 2).toFixed(1) + '" y="' + yy.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="1"></rect>';
      lastX = cx; lastY = yCum(p.cum);
      linePts.push(cx.toFixed(1) + ',' + lastY.toFixed(1));
    });
    var firstLabel = prShortDate(pts[0].ts), lastLabel = prShortDate(pts[n - 1].ts);
    return '<svg class="pr-trend-svg" id="prTrendSvg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="실현손익 추이 그래프">' +
      '<line class="pr-trend-base" x1="' + padL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + zeroY.toFixed(1) + '"></line>' +
      bars +
      '<polyline class="pr-trend-cum" points="' + linePts.join(' ') + '"></polyline>' +
      '<circle class="pr-trend-dot" cx="' + lastX.toFixed(1) + '" cy="' + lastY.toFixed(1) + '" r="2.6"></circle>' +
      '<text class="pr-trend-label" x="' + padL + '" y="' + (H - 5) + '">' + esc(firstLabel) + '</text>' +
      '<text class="pr-trend-label" x="' + (W - padR) + '" y="' + (H - 5) + '" text-anchor="end">' + esc(lastLabel) + '</text>' +
      '<text class="pr-trend-label" x="' + (W - padR) + '" y="10" text-anchor="end">누적 ' + esc(fmtPaperSignedKrw(pts[n - 1].cum)) + '</text>' +
    '</svg>';
  }

  function prHighlightHtml(sym, kind) {
    var isBest = kind === 'best';
    var id = isBest ? 'prBestSymbol' : 'prWorstSymbol';
    var label = isBest ? '🏆 최고 수익 종목' : '⚠️ 최대 손실 종목';
    if (!sym) {
      return '<div class="pr-highlight ' + kind + '" id="' + id + '">' +
        '<div class="pr-highlight-label">' + label + '</div>' +
        '<div class="pr-highlight-name">없음</div>' +
        '<div class="pr-highlight-val flat">—</div>' +
        '<div class="pr-highlight-sub">' + (isBest ? '수익을 실현한 종목이 없어요' : '손실을 실현한 종목이 없어요') + '</div>' +
      '</div>';
    }
    var dir = prDirClass(sym.realized);
    return '<div class="pr-highlight ' + kind + '" id="' + id + '" data-pr-symbol="' + esc(sym.code) + '">' +
      '<div class="pr-highlight-label">' + label + '</div>' +
      '<div class="pr-highlight-name">' + prMarketFlag(sym.market) + ' ' + stockLinkHtml(sym.code, sym.name, sym.market) + '</div>' +
      '<div class="pr-highlight-val ' + dir + '">' + esc(fmtPaperSignedKrw(sym.realized)) + '</div>' +
      '<div class="pr-highlight-sub">매도 ' + sym.sellCount + '회 · 익절 ' + sym.winCount + ' / 손절 ' + sym.lossCount + '</div>' +
    '</div>';
  }

  function renderPaperReport() {
    var body = document.getElementById('paperReportBody');
    if (!body) return null;
    var rep = computePaperReport();
    // 필터 칩 활성 상태
    var chipState = [
      ['prPeriodAll', rep.period === 'all'], ['prPeriodMonth', rep.period === 'month'], ['prPeriod7d', rep.period === '7d'],
      ['prMarketAll', rep.market === 'all'], ['prMarketKr', rep.market === 'kr'], ['prMarketUs', rep.market === 'us']
    ];
    chipState.forEach(function (c) {
      var el = document.getElementById(c[0]);
      if (!el) return;
      el.classList.toggle('active', c[1]);
      el.setAttribute('aria-pressed', c[1] ? 'true' : 'false');
    });

    var periodLabel = rep.period === 'month' ? '이번 달' : rep.period === '7d' ? '최근 7일' : '전체';
    var marketLabel = rep.market === 'kr' ? '🇰🇷 국내' : rep.market === 'us' ? '🇺🇸 미국' : '전체 시장';
    var rDir = prDirClass(rep.realized);
    var realizedTxt = rep.tradeCount ? fmtPaperRealizedText(rep.realized) : '0원';
    var winRateTxt = rep.winRate == null ? '—' : rep.winRate.toFixed(1) + '%';
    var avgWinTxt = rep.avgWin == null ? '—' : '+' + fmtNum(Math.round(rep.avgWin)) + '원';
    var avgLossTxt = rep.avgLoss == null ? '손실 없음' : fmtPaperSignedKrw(rep.avgLoss);
    var pfTxt;
    if (rep.profitFactor == null) pfTxt = '—';
    else if (!isFinite(rep.profitFactor)) pfTxt = '∞ (손실 없음)';
    else pfTxt = rep.profitFactor.toFixed(2);
    var pfSub = rep.lossCount > 0
      ? ('총 수익 +' + fmtNum(Math.round(rep.grossProfit)) + '원 ÷ 총 손실 ' + fmtNum(Math.abs(Math.round(rep.grossLoss))) + '원')
      : (rep.winCount > 0 ? '손실 없이 익절만 ' + rep.winCount + '회' : '매도 체결 없음');

    var html = '';
    html += '<div class="pr-metrics" id="prMetrics">' +
      '<div class="pr-metric main" id="prMetricRealized">' +
        '<div class="pr-metric-label">누적 실현손익 · 원화 합산 (' + esc(periodLabel) + ' · ' + esc(marketLabel) + ')</div>' +
        '<div class="pr-metric-value ' + rDir + '" id="prRealizedPnl">' + esc(realizedTxt) + '</div>' +
        '<div class="pr-metric-sub" id="prRealizedSub">매도 ' + rep.tradeCount + '건 · 이번 달 ' + esc(fmtPaperSignedKrw(rep.monthPnl)) + ' (' + rep.monthCount + '건)</div>' +
      '</div>' +
      '<div class="pr-metric" id="prMetricWinRate">' +
        '<div class="pr-metric-label">매도 기준 승률</div>' +
        '<div class="pr-metric-value" id="prWinRate">' + esc(winRateTxt) + '</div>' +
        '<div class="pr-metric-sub" id="prWinLoss">익절 ' + rep.winCount + '회 / 손절 ' + rep.lossCount + '회' + (rep.flatCount ? ' / 본전 ' + rep.flatCount + '회' : '') + '</div>' +
      '</div>' +
      '<div class="pr-metric" id="prMetricAvg">' +
        '<div class="pr-metric-label">평균 수익 vs 평균 손실</div>' +
        '<div class="pr-metric-value up" id="prAvgWin">' + esc(avgWinTxt) + '</div>' +
        '<div class="pr-metric-sub" id="prAvgLoss">평균 손실 <b class="down">' + esc(avgLossTxt) + '</b></div>' +
      '</div>' +
      '<div class="pr-metric" id="prMetricProfitFactor">' +
        '<div class="pr-metric-label">손익비 (Profit Factor)</div>' +
        '<div class="pr-metric-value" id="prProfitFactor">' + esc(pfTxt) + '</div>' +
        '<div class="pr-metric-sub" id="prProfitFactorSub">' + esc(pfSub) + '</div>' +
      '</div>' +
    '</div>';

    html += '<div class="pr-section" id="prTrendSection">' +
      '<div class="pr-section-title">📈 실현손익 추이</div>' +
      '<div class="pr-trend-wrap" id="prTrendChart">' + paperReportTrendSvg(rep.trend) + '</div>' +
      '<div class="pr-note">막대 = 건별 실현손익(빨강 익절 · 파랑 손절) · 주황 선 = 누적 실현손익</div>' +
    '</div>';

    html += '<div class="pr-section" id="prHighlightSection">' +
      '<div class="pr-section-title">🏆 최고 수익 · 최대 손실 종목</div>' +
      '<div class="pr-highlight-grid">' + prHighlightHtml(rep.bestSymbol, 'best') + prHighlightHtml(rep.worstSymbol, 'worst') + '</div>' +
    '</div>';

    html += '<div class="pr-section" id="prSymbolSection">' +
      '<div class="pr-section-title">📋 종목별 상세 성과 (' + rep.bySymbol.length + '종목)</div>' +
      '<div id="prSymbolList">' +
      (rep.bySymbol.length ? rep.bySymbol.map(function (sym) {
        var d = prDirClass(sym.realized);
        return '<div class="pr-symbol-row" data-pr-symbol="' + esc(sym.code) + '" data-pr-market="' + esc(sym.market) + '">' +
          '<div class="pr-sym-main">' +
            '<div class="pr-sym-name-row">' + stockLinkHtml(sym.code, sym.name, sym.market, 'pr-sym-name') +
              '<span class="pr-sym-badge">' + prMarketFlag(sym.market) + ' ' + esc(sym.exchangeLabel || (sym.market === 'us' ? '미국주식' : '국내주식')) + '</span></div>' +
            '<div class="pr-sym-sub">매수 ' + sym.buyCount + '회 · 매도 ' + sym.sellCount + '회 · 익절 ' + sym.winCount + ' / 손절 ' + sym.lossCount + (sym.flatCount ? ' / 본전 ' + sym.flatCount : '') + '</div>' +
          '</div>' +
          '<div class="pr-sym-side">' +
            '<div class="pr-sym-pnl pr-pnl ' + d + '">' + esc(fmtPaperSignedKrw(sym.realized)) + '</div>' +
            '<div class="pr-sym-win">승률 ' + (sym.winRate == null ? '—' : sym.winRate.toFixed(1) + '%') + '</div>' +
          '</div>' +
        '</div>';
      }).join('') : '<div class="pr-empty" id="prSymbolEmpty">선택한 기간·시장에 매도 체결 내역이 없어요.</div>') +
      '</div>' +
    '</div>';

    html += '<div class="pr-section" id="prRecentSection">' +
      '<div class="pr-section-title">🧾 최근 실현손익 체결 내역 (' + rep.recentTrades.length + '건)</div>' +
      '<div id="prRecentTrades">' +
      (rep.recentTrades.length ? rep.recentTrades.map(function (t) {
        var r = t.rec, us = r.market === 'us', d = prDirClass(t.pnl);
        var avgTxt = r.avgBuyKrw == null ? '—' : prPriceText(r, r.avgBuyLocal, r.avgBuyKrw);
        var priceTxt = prPriceText(r, r.priceLocal, r.priceKrw);
        var roi = r.roiPct == null ? null : Number(r.roiPct);
        return '<div class="pr-trade-row" data-pr-ts="' + esc(r.ts) + '">' +
          '<div class="pr-trade-main">' +
            '<div class="pr-trade-name-row">' + stockLinkHtml(r.code, r.name, us ? 'US' : 'KR', 'pr-trade-name') +
              '<span class="pr-sym-badge">' + prMarketFlag(us ? 'us' : 'kr') + ' ' + esc(r.exchangeLabel || (us ? '미국주식' : '국내주식')) + '</span></div>' +
            '<div class="pr-trade-sub">' + esc(fmtHistoryWhen(r.ts)) + ' · ' + fmtNum(r.qty) + '주 · 매수 평단 ' + esc(avgTxt) + ' → 매도 ' + esc(priceTxt) + '</div>' +
          '</div>' +
          '<div class="pr-trade-right">' +
            '<div class="pr-trade-pnl pr-pnl ' + d + '">' + esc(fmtPaperSignedKrw(t.pnl)) + '</div>' +
            '<div class="pr-trade-roi">' + (roi == null ? '' : (roi > 0 ? '+' : roi < 0 ? '-' : '') + Math.abs(roi).toFixed(2) + '%') + '</div>' +
          '</div>' +
        '</div>';
      }).join('') : '<div class="pr-empty" id="prRecentEmpty">선택한 기간·시장에 실현손익 체결 내역이 없어요.</div>') +
      '</div>' +
    '</div>';

    body.innerHTML = html;
    renderDrawerReportSummary(rep);
    return rep;
  }

  function renderDrawerReportSummary(rep) {
    var el = document.getElementById('drawerReportSummary');
    if (!el) return;
    rep = rep || computePaperReport({ period: 'all', market: 'all' });
    if (!rep.tradeCount) { el.textContent = '승률 · 실현손익 · 손익비 상세'; return; }
    el.textContent = '누적 ' + fmtPaperSignedKrw(rep.realized) + ' · 승률 ' + (rep.winRate == null ? '—' : rep.winRate.toFixed(1) + '%');
  }

  function isPaperReportOpen() { return !!paperReportOpen; }

  function openPaperReport() {
    paperReportOpen = true;
    var modal = document.getElementById('paperReportModal');
    if (modal) modal.classList.remove('hidden');
    renderPaperReport();
    return true;
  }

  function closePaperReport() {
    paperReportOpen = false;
    var modal = document.getElementById('paperReportModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }

  function setPaperReportPeriod(p) {
    paperReportPeriod = normalizeReportPeriod(p);
    renderPaperReport();
    return paperReportPeriod;
  }

  function setPaperReportMarket(m) {
    paperReportMarket = normalizeReportMarket(m);
    renderPaperReport();
    return paperReportMarket;
  }

  function onDrawerReportClick() {
    closeDrawer();
    return openPaperReport();
  }

  // 선택한 달 + 필터의 거래 목록 (최신 체결이 위로 — 저장 배열은 오래된 순이라 뒤에서부터 읽는다)
  function historyEntriesForMonth(monthKey, filter) {
    var out = [];
    for (var i = paperHistory.length - 1; i >= 0; i--) {
      var r = paperHistory[i];
      if (paperHistoryMonthKey(r.ts) !== monthKey) continue;
      if (filter && filter !== 'all' && r.side !== filter) continue;
      out.push(r);
    }
    return out;
  }

  // +150,000원 / -95,000원 / 0원
  function fmtPaperSignedKrw(v) {
    var r = Math.round(Number(v) || 0);
    if (r === 0) return '0원';
    return (r > 0 ? '+' : '') + fmtNum(r) + '원';
  }

  // 실현 손익 합계: +150,000원 (수익) / -95,000원 (손실) / 0원
  function fmtPaperRealizedText(v) {
    var r = Math.round(Number(v) || 0);
    if (r === 0) return '0원';
    return (r > 0 ? '+' : '') + fmtNum(r) + '원 (' + (r > 0 ? '수익' : '손실') + ')';
  }

  // 체결 일시: 2026.12.26 22:35
  function fmtHistoryWhen(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* ============================================================
   * 💧 v1.10.2: 물타기 · 평단가 계산기 (#avgDownModal)
   *  - 종목 상세 `💧 물타기 계산` → 현재 보유 수량·내 평단가·현재가 자동 채움
   *  - 드로어 `💧 물타기 계산기` → 보유 종목 선택 또는 직접 입력
   *  - 수량으로 계산 / 금액으로 계산 · 빠른 추가 버튼 · 실시간 새 평단가·본전 필요 상승률·합산 수량/총 투자금
   *  - `이 수량(N주)으로 바로 매수 주문하기` → 상세 주문 창 매수 수량 칸에 자동 입력
   * ============================================================ */
  function avgDownQuotePrice(code) {
    if (!code) return null;
    var q = paperQuoteFor(code) || (currentCode === code ? quotes[currentCode] : null);
    if (q && q.price != null && isFinite(Number(q.price)) && Number(q.price) > 0) return Number(q.price);
    return null;
  }

  function isAvgDownOpen() { return !!avgDownOpen; }

  function avgDownIsUs() {
    var ctx = avgDownContext;
    return !!(ctx && ctx.market === 'US');
  }

  function fmtAvgDownMoney(v, us) {
    if (v == null || !isFinite(Number(v))) return '—';
    return us ? fmtUsd(Number(v)) : (fmtNum(Math.round(Number(v))) + '원');
  }

  function fmtAvgDownSignedMoney(v, us) {
    if (v == null || !isFinite(Number(v))) return '—';
    var n = Number(v);
    if (us) return (n > 0 ? '+' : n < 0 ? '-' : '') + fmtUsd(Math.abs(n));
    var r = Math.round(n);
    return (r > 0 ? '+' : r < 0 ? '-' : '') + fmtNum(Math.abs(r)) + '원';
  }

  // 입력 칸 값 → 보유 수량·평단·단가·추가 수량/금액·새 평단가·본전 필요 상승률 계산 (로컬 통화 기준)
  function computeAvgDown() {
    var us = avgDownIsUs();
    var qEl = document.getElementById('avgDownQty');
    var aEl = document.getElementById('avgDownAvg');
    var pEl = document.getElementById('avgDownPrice');
    var heldQty = Math.max(0, Math.floor(num(qEl ? qEl.value : null) || 0));
    var avg = Math.max(0, num(aEl ? aEl.value : null) || 0);
    var price = Math.max(0, num(pEl ? pEl.value : null) || 0);
    var addQty = 0, addAmt = 0;
    if (avgDownMode === 'amount') {
      var amtEl = document.getElementById('avgDownAddAmt');
      var amt = Math.max(0, num(amtEl ? amtEl.value : null) || 0);
      addQty = (price > 0 && amt > 0) ? Math.floor(amt / price) : 0;
      addAmt = addQty * price;
    } else {
      var qtyEl = document.getElementById('avgDownAddQty');
      addQty = Math.max(0, Math.floor(num(qtyEl ? qtyEl.value : null) || 0));
      addAmt = addQty * price;
    }
    var totalQty = heldQty + addQty;
    var totalCost = heldQty * avg + addAmt;
    var newAvg = totalQty > 0 ? totalCost / totalQty : 0;
    var avgDiff = newAvg - avg;
    var avgDiffPct = avg > 0 ? (newAvg - avg) / avg * 100 : 0;
    var beBefore = (avg > 0 && price > 0) ? (avg / price - 1) * 100 : null;
    var beAfter = (newAvg > 0 && price > 0) ? (newAvg / price - 1) * 100 : null;
    var curRoi = (avg > 0 && price > 0) ? (price - avg) / avg * 100 : null;
    return {
      us: us, heldQty: heldQty, avg: avg, price: price, addQty: addQty, addAmt: addAmt,
      totalQty: totalQty, totalCost: totalCost, newAvg: newAvg, avgDiff: avgDiff, avgDiffPct: avgDiffPct,
      beBefore: beBefore, beAfter: beAfter, curRoi: curRoi
    };
  }

  function fillAvgDownInputs(vals) {
    vals = vals || {};
    var us = avgDownIsUs();
    var qEl = document.getElementById('avgDownQty');
    var aEl = document.getElementById('avgDownAvg');
    var pEl = document.getElementById('avgDownPrice');
    var addQ = document.getElementById('avgDownAddQty');
    var addA = document.getElementById('avgDownAddAmt');
    var qty = Math.max(0, Math.floor(Number(vals.qty) || 0));
    var avg = Math.max(0, Number(vals.avg) || 0);
    var price = Math.max(0, Number(vals.price) || 0);
    if (qEl) qEl.value = String(qty);
    if (aEl) aEl.value = avg > 0 ? (us ? fmtNumberFixed(avg, 2) : String(Math.round(avg))) : '';
    if (pEl) pEl.value = price > 0 ? (us ? fmtNumberFixed(price, 2) : String(Math.round(price))) : '';
    if (addQ) addQ.value = '0';
    if (addA) addA.value = '0';
  }

  // 결과 영역만 다시 그림 (입력 이벤트마다 호출 · 입력 칸 값은 건드리지 않는다)
  function updateAvgDownResultsUI() {
    var c = computeAvgDown();
    var us = c.us;
    var curEl = document.getElementById('avgDownCurPrice');
    if (curEl) {
      curEl.textContent = '현재가 ' + (c.price > 0 ? fmtAvgDownMoney(c.price, us) : '—');
      var cdir = (c.price > 0 && c.avg > 0) ? (c.price < c.avg ? 'down' : c.price > c.avg ? 'up' : 'flat') : 'flat';
      curEl.className = 'avgdown-cur-price ' + cdir;
    }
    var heldSum = document.getElementById('avgDownHeldSummary');
    if (heldSum) heldSum.textContent = '현재 보유: ' + fmtNum(c.heldQty) + '주 · 내 평단: ' + (c.avg > 0 ? fmtAvgDownMoney(c.avg, us) : '—');
    var roiEl = document.getElementById('avgDownHeldRoi');
    if (roiEl) {
      if (c.curRoi == null) { roiEl.textContent = '—'; roiEl.className = 'avgdown-held-roi flat'; }
      else {
        roiEl.textContent = (c.curRoi > 0 ? '+' : '') + c.curRoi.toFixed(2) + '%';
        roiEl.className = 'avgdown-held-roi ' + (c.curRoi > 0 ? 'up' : c.curRoi < 0 ? 'down' : 'flat');
      }
    }
    var newAvgEl = document.getElementById('avgDownNewAvg');
    if (newAvgEl) {
      newAvgEl.innerHTML = '<span class="avgdown-res-old">' + esc(c.avg > 0 ? fmtAvgDownMoney(c.avg, us) : '—') + '</span> → ' +
        '<span class="avgdown-res-new" id="avgDownNewAvgVal">' + esc(c.totalQty > 0 && c.newAvg > 0 ? fmtAvgDownMoney(c.newAvg, us) : '—') + '</span>';
    }
    var diffEl = document.getElementById('avgDownAvgDiff');
    if (diffEl) {
      if (c.addQty > 0 && c.avg > 0 && c.price > 0) {
        var d = c.avgDiff;
        var dcls = d < 0 ? 'down' : d > 0 ? 'up' : 'flat';
        diffEl.className = 'avgdown-res-badge ' + dcls;
        diffEl.textContent = '평단가 ' + fmtAvgDownSignedMoney(d, us) + ' (' + (d > 0 ? '+' : '') + c.avgDiffPct.toFixed(2) + '%)';
      } else {
        diffEl.className = 'avgdown-res-badge flat';
        diffEl.textContent = c.avg > 0 ? '추가 매수 수량·단가를 입력하면 새 평단가가 계산돼요' : '보유 평단가를 입력하면 계산돼요';
      }
    }
    var beEl = document.getElementById('avgDownBreakEven');
    if (beEl) {
      var fbe = function (v) { return v == null ? '—' : ((v > 0 ? '+' : '') + v.toFixed(1) + '%'); };
      beEl.textContent = fbe(c.beBefore) + ' → ' + fbe(c.beAfter);
      beEl.className = 'avgdown-res-val' + (c.beAfter != null ? (c.beAfter > 0 ? ' up' : ' flat') : '');
    }
    var totEl = document.getElementById('avgDownTotal');
    if (totEl) {
      totEl.textContent = fmtNum(c.totalQty) + '주 · ' + fmtAvgDownMoney(c.totalQty > 0 ? c.totalCost : 0, us);
    }
    var sub = document.getElementById('avgDownAddQtySub');
    if (sub) sub.textContent = '주 (' + fmtAvgDownMoney(c.addAmt, us) + ')';
    var btn = document.getElementById('btnAvgDownApply');
    if (btn) {
      btn.textContent = '이 수량(' + fmtNum(c.addQty) + '주)으로 바로 매수 주문하기';
      btn.disabled = !(c.addQty > 0);
      try { btn.style.opacity = c.addQty > 0 ? '1' : '0.45'; } catch (e) {}
    }
    return c;
  }

  // 모달 전체 렌더 (헤더·모드·단위·빠른 버튼·보유 종목 선택 목록 + 결과)
  function renderAvgDownModal() {
    var modal = document.getElementById('avgDownModal');
    if (!modal) return null;
    if (!avgDownContext) avgDownContext = { source: 'drawer', code: null, name: '직접 입력', market: 'KR' };
    var ctx = avgDownContext;
    var us = ctx.market === 'US';
    var pickRow = document.getElementById('avgDownPickRow');
    var sel = document.getElementById('avgDownHoldingSelect');
    if (pickRow) pickRow.classList.toggle('hidden', ctx.source !== 'drawer');
    if (sel && ctx.source === 'drawer') {
      var opt = '<option value="">직접 입력</option>';
      paper.holdings.forEach(function (h) {
        opt += '<option value="' + esc(h.code) + '">' + esc(h.name) + ' (' + esc(h.code) + ')' +
          (h.ccy === 'USD' ? ' · US' : '') + '</option>';
      });
      sel.innerHTML = opt;
      sel.value = ctx.code || '';
    }
    var nmEl = document.getElementById('avgDownStockName');
    if (nmEl) nmEl.textContent = ctx.code ? (ctx.name + ' (' + ctx.code + ')') : '직접 입력';
    /* 🔗 v2.1.9: 모달 상단 종목명을 누르면 종목 상세로 이동 (보유 종목을 고른 경우) */
    var avgHeadEl = document.getElementById('avgDownStockHead');
    if (avgHeadEl) {
      var avgHasLink = !!ctx.code;
      if (avgHasLink) {
        avgHeadEl.setAttribute('data-sl-code', String(ctx.code).toUpperCase());
        avgHeadEl.setAttribute('data-sl-name', String(ctx.name || ctx.code));
        avgHeadEl.setAttribute('data-sl-market', stockLinkMarketOf(ctx.code, ctx.market));
        avgHeadEl.setAttribute('role', 'button');
        avgHeadEl.setAttribute('aria-label', String(ctx.name || ctx.code) + ' 종목 상세 보기');
      } else if (avgHeadEl.removeAttribute) {
        avgHeadEl.removeAttribute('data-sl-code');
        avgHeadEl.removeAttribute('data-sl-name');
        avgHeadEl.removeAttribute('data-sl-market');
        avgHeadEl.removeAttribute('role');
        avgHeadEl.removeAttribute('aria-label');
      } else {
        avgHeadEl.setAttribute('data-sl-code', '');
        avgHeadEl.setAttribute('data-sl-name', '');
        avgHeadEl.setAttribute('data-sl-market', '');
      }
      avgHeadEl.classList.toggle('stock-link-host', avgHasLink);
    }
    var m1 = document.getElementById('btnAvgDownModeQty');
    var m2 = document.getElementById('btnAvgDownModeAmt');
    if (m1) { m1.classList.toggle('active', avgDownMode === 'qty'); m1.setAttribute('aria-pressed', avgDownMode === 'qty' ? 'true' : 'false'); }
    if (m2) { m2.classList.toggle('active', avgDownMode === 'amount'); m2.setAttribute('aria-pressed', avgDownMode === 'amount' ? 'true' : 'false'); }
    var qf = document.getElementById('avgDownQtyField');
    var af = document.getElementById('avgDownAmtField');
    if (qf) qf.classList.toggle('hidden', avgDownMode !== 'qty');
    if (af) af.classList.toggle('hidden', avgDownMode !== 'amount');
    var pu = document.getElementById('avgDownPriceUnit');
    var au = document.getElementById('avgDownAddAmtUnit');
    if (pu) pu.textContent = us ? '$' : '원';
    if (au) au.textContent = us ? '$' : '원';
    var qa = document.getElementById('avgDownQuickAmt');
    if (qa) {
      qa.innerHTML = us
        ? '<button type="button" class="avgdown-quick-btn" data-avg-amt="100">+$100</button>' +
          '<button type="button" class="avgdown-quick-btn" data-avg-amt="500">+$500</button>' +
          '<button type="button" class="avgdown-quick-btn" data-avg-amt="1000">+$1,000</button>'
        : '<button type="button" class="avgdown-quick-btn" data-avg-amt="1000000">+100만</button>' +
          '<button type="button" class="avgdown-quick-btn" data-avg-amt="5000000">+500만</button>' +
          '<button type="button" class="avgdown-quick-btn" data-avg-amt="10000000">+1,000만</button>';
    }
    return updateAvgDownResultsUI();
  }

  function openAvgDownModal() {
    avgDownOpen = true;
    var modal = document.getElementById('avgDownModal');
    if (modal) modal.classList.remove('hidden');
    renderAvgDownModal();
    return true;
  }

  function closeAvgDownModal() {
    avgDownOpen = false;
    var modal = document.getElementById('avgDownModal');
    if (modal) modal.classList.add('hidden');
  }

  // 종목 상세 `💧 물타기 계산` → 현재 종목의 보유 수량·내 평단가·현재가 자동 채움 (미보유 시 0주 / 현재가)
  function openAvgDownFromDetail() {
    if (!currentCode) return false;
    var h = findHolding(currentCode);
    var nm = (detailFallback && detailFallback.name) || (h && h.name) || currentCode;
    var us = isUS() || !!(h && h.ccy === 'USD');
    var price = avgDownQuotePrice(currentCode);
    if (price == null) {
      var pEl = document.getElementById('paperPriceInput');
      var pv = pEl ? num(pEl.value) : null;
      if (pv != null && isFinite(pv) && pv > 0) price = pv;
    }
    avgDownContext = { source: 'detail', code: currentCode, name: nm, market: us ? 'US' : 'KR' };
    // 종목 상세에서 열면 수량 모드로 시작
    avgDownMode = 'qty';
    fillAvgDownInputs({ qty: h ? h.qty : 0, avg: h ? (holdingAvgPrice(h) || 0) : 0, price: price != null ? price : 0 });
    return openAvgDownModal();
  }

  // 드로어 `💧 물타기 계산기` → 보유 종목이 있으면 첫 종목을 채워 두고, 목록/직접 입력으로 바꿀 수 있다
  function openAvgDownFromDrawer() {
    closeDrawer();
    var holdings = paper.holdings || [];
    avgDownMode = 'qty';
    if (holdings.length) {
      var h = holdings[0];
      avgDownContext = { source: 'drawer', code: h.code, name: h.name, market: h.ccy === 'USD' ? 'US' : 'KR' };
      fillAvgDownInputs({ qty: h.qty, avg: holdingAvgPrice(h) || 0, price: avgDownQuotePrice(h.code) || 0 });
    } else {
      avgDownContext = { source: 'drawer', code: null, name: '직접 입력', market: 'KR' };
      fillAvgDownInputs({ qty: 0, avg: 0, price: 0 });
    }
    return openAvgDownModal();
  }

  function onDrawerAvgDownClick() {
    closeDrawer();
    return openAvgDownFromDrawer();
  }

  // 드로어 모달의 보유 종목 선택 변경
  function onAvgDownPickChange(code) {
    code = code ? String(code) : '';
    if (!code) {
      avgDownContext = { source: 'drawer', code: null, name: '직접 입력', market: 'KR' };
      avgDownMode = 'qty';
      renderAvgDownModal();
      return null;
    }
    var h = findHolding(code);
    if (!h) return null;
    avgDownContext = { source: 'drawer', code: h.code, name: h.name, market: h.ccy === 'USD' ? 'US' : 'KR' };
    avgDownMode = 'qty';
    fillAvgDownInputs({ qty: h.qty, avg: holdingAvgPrice(h) || 0, price: avgDownQuotePrice(h.code) || 0 });
    renderAvgDownModal();
    return h.code;
  }

  function setAvgDownMode(mode) {
    avgDownMode = mode === 'amount' ? 'amount' : 'qty';
    renderAvgDownModal();
    return avgDownMode;
  }

  function onAvgDownQuickQty(n) {
    var el = document.getElementById('avgDownAddQty');
    var cur = el ? Math.max(0, Math.floor(num(el.value) || 0)) : 0;
    var v = cur + Math.max(0, Math.floor(Number(n) || 0));
    if (el) el.value = String(v);
    updateAvgDownResultsUI();
    return v;
  }

  function onAvgDownQuickAmt(amt) {
    var el = document.getElementById('avgDownAddAmt');
    var us = avgDownIsUs();
    var cur = el ? Math.max(0, num(el.value) || 0) : 0;
    var v = cur + Math.max(0, Number(amt) || 0);
    if (el) el.value = us ? fmtNumberFixed(v, 2) : String(Math.round(v));
    updateAvgDownResultsUI();
    return v;
  }

  // `이 수량(N주)으로 바로 매수 주문하기` — 모달 닫고 상세 주문 칸 매수 수량에 자동 입력
  function applyAvgDownToTrade() {
    var c = computeAvgDown();
    if (!c || c.addQty <= 0) {
      toast('💧 추가 매수 수량을 1주 이상 입력해 주세요.');
      return false;
    }
    var ctx = avgDownContext || {};
    var code = ctx.code || null;
    closeAvgDownModal();
    if (!code) {
      try { if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(String(c.addQty)); } catch (e) {}
      toast('💧 매수 수량 ' + fmtNum(c.addQty) + '주 — 종목 상세의 매수 수량 칸에 입력해 주세요.');
      return true;
    }
    if (currentCode !== code || !isDetailActive()) {
      var h = findHolding(code);
      if (h) openPaperHoldingDetail(code);
      else openDetail(code, ctx.name || code, '');
    }
    var qtyEl = document.getElementById('tradeQty');
    if (qtyEl) qtyEl.value = String(c.addQty);
    tradeEditSource = 'qty';
    if (typeof setOrderMode === 'function') setOrderMode('instant');
    syncAmountFromQty();
    updateTradeUI();
    setTradeMsg('💧 물타기 계산 결과 ' + fmtNum(c.addQty) + '주를 매수 수량에 넣었어요. 매수 버튼을 눌러 주문하세요.', '');
    var sec = document.getElementById('secTrade');
    try { if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    toast('💧 매수 수량 ' + fmtNum(c.addQty) + '주를 주문 칸에 넣었어요.');
    return true;
  }

  /* ============================================================
   * 📊 v1.10.2: 포트폴리오 비중 도넛 통합 카드 (#paperHoldings 안)
   *  - 모의투자 화면의 한국/미국 구분 없이 전체 통합 보유 종목 + 원화 예수금(현금) 기준
   *  - 미국 주식은 현재 환율(fxCache.rate)로 원화 환산
   *  - 상단 요약(총 평가자산 · 국내/미국/현금 비중) → SVG 도넛(구멍에 최대 비중) → 통합 리스트
   *    (색상 점 · 종목명 · 비중 % · N주 · 평단 · 평가액 · 수익률 · › → 누르면 종목 상세 이동)
   * ============================================================ */
  function fmtPortfolioPctShort(p) {
    var v = Math.round((Number(p) || 0) * 10) / 10;
    if (Math.abs(v - Math.round(v)) < 1e-9) return Math.round(v) + '%';
    return v.toFixed(1) + '%';
  }

  function fmtPortfolioRoi(roi) {
    if (roi == null || !isFinite(Number(roi))) return '—';
    var v = Number(roi);
    if (Math.abs(v) < 0.05) return '0.0%';
    return (v > 0 ? '+' : '-') + Math.abs(v).toFixed(1) + '%';
  }

  // 전체 자산 비중 (국내 + 미국 + 원화 예수금) — 도넛 차트 · 통합 리스트 데이터
  function computePortfolioAllocation() {
    var holdings = [];
    var kr = 0, us = 0;
    paper.holdings.forEach(function (h) {
      var q = paperQuoteFor(h.code);
      var price = (q && q.price != null) ? q.price : h.avg;
      var rate = paperKrwRate(h.ccy);
      var val = price * h.qty * rate;
      var cost = h.avg * h.qty * rate;
      var diff = val - cost;
      var roi = cost > 0 ? diff / cost * 100 : 0;
      var market = paperMarketOf(h);
      holdings.push({
        key: market + ':' + h.code, kind: 'holding', code: h.code, name: h.name, market: market,
        ccy: h.ccy, qty: h.qty, avg: h.avg, val: val, cost: cost, diff: diff, roi: roi
      });
      if (market === 'US') us += val; else kr += val;
    });
    holdings.sort(function (a, b) { return b.val - a.val; });
    var cash = Math.max(0, Number(paper.cash) || 0);
    var total = kr + us + cash;
    var slices = [];
    if (total > 0) {
      holdings.forEach(function (w, i) {
        slices.push({
          key: w.key, kind: 'holding', code: w.code, name: w.name, market: w.market, ccy: w.ccy,
          qty: w.qty, avg: w.avg, val: w.val, cost: w.cost, diff: w.diff, roi: w.roi,
          weight: w.val / total * 100, color: PORTFOLIO_COLORS[i % PORTFOLIO_COLORS.length], cash: false
        });
      });
      if (cash > 0) {
        slices.push({
          key: 'cash', kind: 'cash', code: '', name: '현금 (예수금)', market: 'CASH', ccy: 'KRW',
          qty: 0, avg: 0, val: cash, cost: 0, diff: null, roi: null,
          weight: cash / total * 100, color: PORTFOLIO_CASH_COLOR, cash: true
        });
      }
    }
    var biggest = null;
    slices.forEach(function (s) { if (!biggest || s.weight > biggest.weight) biggest = s; });
    return {
      total: total, holdTotal: kr + us, cash: cash, count: holdings.length,
      kr: kr, us: us,
      krPct: total > 0 ? kr / total * 100 : 0,
      usPct: total > 0 ? us / total * 100 : 0,
      cashPct: total > 0 ? cash / total * 100 : 0,
      slices: slices, biggest: biggest, empty: !(total > 0)
    };
  }

  // SVG 도넛 차트 (stroke-dasharray 원호) — 가운데 구멍은 HTML 오버레이로 최대 비중 표시
  function portfolioDonutSvg(alloc) {
    if (!alloc || !alloc.slices || !alloc.slices.length) return '';
    var cx = 100, cy = 100, r = 72, sw = 30;
    var C = 2 * Math.PI * r;
    var gap = alloc.slices.length > 1 ? 2.4 : 0;
    var offset = 0;
    var parts = '';
    alloc.slices.forEach(function (s) {
      var segLen = Math.max(0, C * (s.weight / 100) - gap);
      if (segLen > 0.01) {
        parts += '<circle class="pf-arc" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + s.color + '"' +
          ' stroke-width="' + sw + '" stroke-dasharray="' + segLen.toFixed(2) + ' ' + (C - segLen).toFixed(2) + '"' +
          ' stroke-dashoffset="' + (-offset).toFixed(2) + '" data-pf-key="' + esc(s.key) + '"></circle>';
      }
      offset += C * (s.weight / 100);
    });
    return '<svg class="pf-donut-svg" id="portfolioDonutSvg" viewBox="0 0 200 200" role="img" aria-label="포트폴리오 비중 도넛 차트">' +
      '<g transform="rotate(-90 ' + cx + ' ' + cy + ')">' + parts + '</g></svg>';
  }

  // 통합 카드 HTML — #paperHoldings 안에 렌더 (기존 보유 종목 카드 자리를 대체)
  function portfolioCardHtml(alloc) {
    if (!alloc) alloc = computePortfolioAllocation();
    if (alloc.empty) {
      return '<div class="paper-holdings-card paper-portfolio-card" id="paperPortfolioCard">' +
        '<div class="paper-empty pf-empty" id="portfolioEmpty">아직 보유한 종목이 없어요.<br>보유 자산이 없어요 · 종목 상세에서 매수해 보세요.</div>' +
      '</div>';
    }
    var biggest = alloc.biggest;
    var bdir = !biggest || biggest.cash ? 'flat' : (biggest.roi > 0 ? 'up' : biggest.roi < 0 ? 'down' : 'flat');
    var html = '<div class="paper-holdings-card paper-portfolio-card" id="paperPortfolioCard">';
    html += '<div class="pf-summary" id="portfolioSummary">' +
      '<div class="pf-sum-left">' +
        '<div class="pf-sum-label">총 평가자산 (보유 ' + alloc.count + '종목 + 현금)</div>' +
        '<div class="pf-sum-total" id="portfolioTotal">' + fmtNum(Math.round(alloc.total)) + '원</div>' +
      '</div>' +
      '<div class="pf-sum-right">' +
        '<div class="pf-sum-mix" id="portfolioMix">국내 ' + fmtPortfolioPctShort(alloc.krPct) + ' · 미국 ' + fmtPortfolioPctShort(alloc.usPct) + '</div>' +
        '<div class="pf-sum-cash" id="portfolioCashPct">예수금(현금) ' + fmtPortfolioPctShort(alloc.cashPct) + '</div>' +
      '</div>' +
    '</div>';
    html += '<div class="pf-donut-wrap">' +
      '<div class="pf-donut-box">' + portfolioDonutSvg(alloc) +
        '<div class="pf-donut-center' + (biggest && !biggest.cash ? ' stock-link-host' : '') + '" id="portfolioCenter"' +
          ((biggest && !biggest.cash) ? stockLinkAttrs(biggest.code, biggest.name, biggest.market) + ' role="button"' : '') + '>' +
          '<span class="pf-dc-label">최대 비중</span>' +
          '<b class="pf-dc-name" id="portfolioCenterName">' + esc(biggest ? biggest.name : '') + '</b>' +
          '<span class="pf-dc-pct ' + bdir + '" id="portfolioCenterPct">' + (biggest ? biggest.weight.toFixed(1) : '0.0') + '%</span>' +
        '</div>' +
      '</div>' +
    '</div>';
    html += '<div class="pf-legend" id="portfolioLegend">';
    alloc.slices.forEach(function (s) {
      var dir = s.cash ? 'flat' : (Math.abs(s.roi) < 0.05 ? 'flat' : (s.roi > 0 ? 'up' : 'down'));
      var wTxt = s.weight.toFixed(1) + '%';
      var vTxt = fmtNum(Math.round(s.val)) + '원';
      var roiTxt = s.cash ? '—' : fmtPortfolioRoi(s.roi);
      if (s.cash) {
        html += '<div class="pf-row pf-cash-row" data-pf-key="cash">' +
          '<span class="pf-dot" style="background:' + s.color + '"></span>' +
          '<div class="pf-row-main ph-main">' +
            '<div class="pf-row-top"><span class="ph-name">' + esc(s.name) + '</span><span class="pf-weight">' + wTxt + '</span></div>' +
            '<div class="pf-row-sub ph-sub">주문 가능 금액</div>' +
          '</div>' +
          '<div class="pf-row-right ph-right">' +
            '<div class="ph-val">' + vTxt + '</div>' +
            '<div class="ph-ret flat">' + roiTxt + '</div>' +
          '</div>' +
          '<span class="pf-arrow pf-arrow-none" aria-hidden="true"></span>' +
        '</div>';
        return;
      }
      var avgTxt = s.ccy === 'USD' ? fmtUsd(s.avg) : (fmtNum(Math.round(s.avg)) + '원');
      html += '<button type="button" class="paper-holding pf-row" data-paper-code="' + esc(s.code) +
          '" data-paper-ccy="' + esc(s.ccy) + '" data-pf-key="' + esc(s.key) + '">' +
        '<span class="pf-dot" style="background:' + s.color + '"></span>' +
        '<div class="pf-row-main ph-main">' +
          '<div class="pf-row-top"><span class="ph-name">' + esc(s.name) + '</span><span class="pf-weight">' + wTxt + '</span></div>' +
          '<div class="pf-row-sub ph-sub">' + fmtNum(s.qty) + '주 · 평단 ' + avgTxt + '</div>' +
        '</div>' +
        '<div class="pf-row-right ph-right">' +
          '<div class="ph-val">' + vTxt + '</div>' +
          '<div class="ph-ret ' + dir + '">' + roiTxt + '</div>' +
        '</div>' +
        '<span class="pf-arrow" aria-hidden="true">›</span>' +
      '</button>';
    });
    html += '</div></div>';
    return html;
  }

  /* ============================================================
   * 📅 v1.10.2: 수익률 캘린더 (#pnlCalendarModal · 왼쪽 ☰ 드로어 `📅 수익률 캘린더`)
   *  - 월 이동 ◀ YYYY년 M월 ▶ · 월간 실현손익(매도 realizedPnl 합) · 월간 승률(익절 ÷ (익절+손절))
   *  - 7열 달력(일~토) — 매도 실현손익이 있는 날은 수익/손실 배경 + 금액, 날짜 탭 → 상세 카드
   * ============================================================ */
  function paperHistoryDayKey(ts) {
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function computePnlCalendarMonth(monthKey) {
    monthKey = monthKey || currentHistoryMonthKey();
    var m = /^(\d{4})-(\d{2})$/.exec(String(monthKey));
    var y = m ? Number(m[1]) : new Date().getFullYear();
    var mo = m ? Number(m[2]) : (new Date().getMonth() + 1);
    var daysInMonth = new Date(y, mo, 0).getDate();
    var firstDow = new Date(y, mo - 1, 1).getDay();
    var daily = {};
    var monthPnl = 0, sellCount = 0, buyCount = 0, winCount = 0, lossCount = 0, flatCount = 0;
    paperHistory.forEach(function (r) {
      if (paperHistoryMonthKey(r.ts) !== monthKey) return;
      var dk = paperHistoryDayKey(r.ts);
      if (!dk) return;
      if (!daily[dk]) daily[dk] = { day: Number(dk.slice(8, 10)), date: dk, pnl: 0, sellCount: 0, buyCount: 0, trades: [] };
      var cell = daily[dk];
      cell.trades.push(r);
      if (r.side === 'sell') {
        cell.sellCount += 1; sellCount += 1;
        var pnl = paperRecordRealizedPnl(r);
        if (pnl != null) {
          cell.pnl += pnl; monthPnl += pnl;
          if (pnl > 0) winCount += 1; else if (pnl < 0) lossCount += 1; else flatCount += 1;
        }
      } else {
        cell.buyCount += 1; buyCount += 1;
      }
    });
    Object.keys(daily).forEach(function (k) {
      daily[k].trades.sort(function (a, b) { return Number(b.ts) - Number(a.ts); });
    });
    var decided = winCount + lossCount;
    var winRate = decided > 0 ? winCount / decided * 100 : null;
    return {
      monthKey: monthKey, year: y, month: mo, label: y + '년 ' + mo + '월',
      daysInMonth: daysInMonth, firstDow: firstDow, daily: daily,
      monthPnl: monthPnl, sellCount: sellCount, buyCount: buyCount,
      winCount: winCount, lossCount: lossCount, flatCount: flatCount, winRate: winRate
    };
  }

  // 달력 셀 금액: +34만 / -8만 / +12.5만 / +12,345원 / 0원
  function fmtPnlCalendarCell(v) {
    var r = Math.round(Number(v) || 0);
    if (r === 0) return '0원';
    var abs = Math.abs(r);
    var sign = r > 0 ? '+' : '-';
    if (abs >= 10000) {
      var man = Math.round(abs / 1000) / 10;
      var manTxt = (Math.abs(man - Math.round(man)) < 1e-9) ? String(Math.round(man)) : man.toFixed(1);
      return sign + manTxt + '만';
    }
    return sign + fmtNum(abs) + '원';
  }

  function defaultPnlCalendarDay(cal) {
    var todayKey = paperHistoryDayKey(Date.now());
    if (todayKey.indexOf(cal.monthKey + '-') === 0) return todayKey;
    var days = Object.keys(cal.daily).sort();
    if (days.length) return days[days.length - 1];
    return cal.monthKey + '-01';
  }

  // 달력 아래 날짜 선택 상세 카드 — `M월 D일 (요일) 매매 내역` · 일별 합계 · 그날 거래 목록
  function pnlCalendarDayDetailHtml(cal, dateKey) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (!m) return '<div class="pnl-cal-empty">날짜를 선택하면 매매 내역이 표시돼요.</div>';
    var y = Number(m[1]), mo = Number(m[2]), day = Number(m[3]);
    var dowName = ['일', '월', '화', '수', '목', '금', '토'][new Date(y, mo - 1, day).getDay()];
    var cell = cal.daily && cal.daily[dateKey];
    var trades = cell ? cell.trades : [];
    var dayPnl = cell ? cell.pnl : 0;
    var dr = Math.round(dayPnl);
    var dir = dr > 0 ? 'up' : dr < 0 ? 'down' : 'flat';
    var html = '<div class="pnl-day-head">' +
      '<span class="pnl-day-title" id="pnlDayTitle">' + mo + '월 ' + day + '일 (' + dowName + ') 매매 내역</span>' +
      '<span class="pnl-day-total" id="pnlDayTotal">일별 합계 <b class="' + dir + '">' + esc(fmtPaperSignedKrw(dayPnl)) + '</b></span>' +
    '</div>';
    if (!trades.length) {
      html += '<div class="pnl-day-empty">이 날은 매매 내역이 없어요.</div>';
      return html;
    }
    html += '<div class="pnl-day-list">';
    trades.forEach(function (r) {
      var isSell = r.side === 'sell';
      var us = r.market === 'us';
      var pnl = isSell ? paperRecordRealizedPnl(r) : null;
      var rowDir = 'flat';
      var pnlTxt = '—', roiTxt = '—';
      if (isSell && pnl != null) {
        rowDir = pnl > 0 ? 'up' : pnl < 0 ? 'down' : 'flat';
        pnlTxt = fmtPaperSignedKrw(pnl);
        var roi = r.roiPct == null ? null : Number(r.roiPct);
        if (roi != null && isFinite(roi)) {
          roiTxt = (roi > 0 ? '+' : roi < 0 ? '-' : '') + Math.abs(roi).toFixed(2) + '%';
        }
      }
      var td = new Date(Number(r.ts));
      var timeTxt = isNaN(td.getTime()) ? '' : (pad2(td.getHours()) + ':' + pad2(td.getMinutes()));
      html += '<div class="pnl-day-row ' + (isSell ? 'sell' : 'buy') + '" data-pnl-row="' + esc(r.ts) + '" data-pnl-side="' + (isSell ? 'sell' : 'buy') + '">' +
        '<div class="pnl-day-row-main">' +
          stockLinkHtml(r.code, r.name, us ? 'US' : 'KR', 'pnl-day-name') +
          '<span class="pnl-day-side ' + (isSell ? 'sell' : 'buy') + '">' + (isSell ? '매도' : '매수') + '</span>' +
          '<span class="pnl-day-qty">' + fmtNum(r.qty) + '주' + (us ? ' · US' : '') + '</span>' +
          (timeTxt ? '<span class="pnl-day-time">' + esc(timeTxt) + '</span>' : '') +
        '</div>' +
        '<div class="pnl-day-row-right">' +
          '<span class="pnl-day-pnl ' + rowDir + '">' + esc(pnlTxt) + '</span>' +
          '<span class="pnl-day-roi ' + rowDir + '">' + esc(roiTxt) + '</span>' +
        '</div>' +
      '</div>';
    });
    html += '</div>';
    return html;
  }

  function renderPnlCalendar() {
    var grid = document.getElementById('pnlCalendarGrid');
    var detail = document.getElementById('pnlCalDayDetail');
    var lbl = document.getElementById('pnlCalMonthLabel');
    var pnlEl = document.getElementById('pnlCalMonthPnl');
    var winEl = document.getElementById('pnlCalMonthWin');
    if (!grid) return null;
    if (!pnlCalendarMonth) pnlCalendarMonth = defaultHistoryMonth();
    var cal = computePnlCalendarMonth(pnlCalendarMonth);
    if (lbl) lbl.textContent = cal.label;
    var mr = Math.round(cal.monthPnl);
    var mdir = mr > 0 ? 'up' : mr < 0 ? 'down' : 'flat';
    if (pnlEl) {
      pnlEl.className = 'pnl-cal-sum-val ' + mdir;
      pnlEl.textContent = fmtPaperSignedKrw(cal.monthPnl);
    }
    if (winEl) {
      winEl.textContent = cal.winRate == null ? '승률 —' : ('승률 ' + cal.winRate.toFixed(1) + '%');
    }
    var monthPrefix = pnlCalendarMonth + '-';
    if (!pnlCalendarSelected || pnlCalendarSelected.indexOf(monthPrefix) !== 0) {
      pnlCalendarSelected = defaultPnlCalendarDay(cal);
    }
    var html = '';
    for (var b = 0; b < cal.firstDow; b++) html += '<div class="pnl-cal-cell empty" aria-hidden="true"></div>';
    for (var d = 1; d <= cal.daysInMonth; d++) {
      var dateKey = cal.monthKey + '-' + pad2(d);
      var cell = cal.daily[dateKey];
      var dow = (cal.firstDow + d - 1) % 7;
      var cls = 'pnl-cal-cell';
      if (dow === 0) cls += ' sun'; else if (dow === 6) cls += ' sat';
      var pnlTxt = '';
      if (cell) {
        if (cell.sellCount > 0) {
          var pr = Math.round(cell.pnl);
          var pdir = pr > 0 ? 'up' : pr < 0 ? 'down' : 'flat';
          cls += ' has-pnl ' + pdir;
          pnlTxt = '<span class="pnl-cal-pnl ' + pdir + '">' + esc(fmtPnlCalendarCell(cell.pnl)) + '</span>';
        }
        if (cell.buyCount > 0) cls += ' has-buy';
      }
      if (dateKey === pnlCalendarSelected) cls += ' selected';
      html += '<button type="button" class="' + cls + '" data-pnl-day="' + esc(dateKey) + '" role="gridcell" aria-selected="' + (dateKey === pnlCalendarSelected ? 'true' : 'false') + '">' +
        '<span class="pnl-cal-day">' + d + '</span>' + pnlTxt + '</button>';
    }
    grid.innerHTML = html;
    if (detail) detail.innerHTML = pnlCalendarDayDetailHtml(cal, pnlCalendarSelected);
    return cal;
  }

  function isPnlCalendarOpen() { return !!pnlCalendarOpen; }

  function openPnlCalendar() {
    var el = document.getElementById('pnlCalendarModal');
    if (!el) return false;
    pnlCalendarMonth = defaultHistoryMonth();
    pnlCalendarSelected = null;
    pnlCalendarOpen = true;
    renderPnlCalendar();
    el.classList.remove('hidden');
    return true;
  }

  function closePnlCalendar() {
    pnlCalendarOpen = false;
    var el = document.getElementById('pnlCalendarModal');
    if (el) el.classList.add('hidden');
  }

  function onPnlCalendarMonthShift(delta) {
    pnlCalendarMonth = shiftHistoryMonth(pnlCalendarMonth || defaultHistoryMonth(), delta);
    pnlCalendarSelected = null;
    renderPnlCalendar();
  }

  function onPnlCalendarSelectDay(dateKey) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return null;
    pnlCalendarSelected = dateKey;
    renderPnlCalendar();
    return pnlCalendarSelected;
  }

  function onPnlCalendarGridClick(e) {
    var cell = e && e.target && e.target.closest ? e.target.closest('[data-pnl-day]') : null;
    if (!cell) return;
    onPnlCalendarSelectDay(cell.getAttribute('data-pnl-day'));
  }

  function onDrawerPnlCalendarClick() {
    closeDrawer();
    return openPnlCalendar();
  }

  function renderDrawerPnlCalSummary() {
    var el = document.getElementById('drawerPnlCalSummary');
    if (!el) return;
    var cal = computePnlCalendarMonth(currentHistoryMonthKey());
    if (!cal.sellCount) { el.textContent = '이번 달 매도 내역 없음 · 일별 실현손익 달력'; return; }
    el.textContent = '이번 달 ' + fmtPaperSignedKrw(cal.monthPnl) + ' · 승률 ' + (cal.winRate == null ? '—' : cal.winRate.toFixed(1) + '%');
  }

  // #paperHistoryCard — 모의투자 화면 상단 고정(총 투자 손익률 카드 바로 아래): 총 거래 건수 · 누적 실현 손익 · 상세보기 안내
  function renderPaperHistoryCard() {
    var card = document.getElementById('paperHistoryCard');
    if (!card) return;
    var s = paperHistorySummary();
    var pnlEl = document.getElementById('phcPnl');
    var cntEl = document.getElementById('phcCount');
    var subEl = document.getElementById('phcSub');
    var r = Math.round(s.realized);
    var dir = r > 0 ? 'up' : r < 0 ? 'down' : 'flat';
    if (cntEl) cntEl.textContent = s.count + '건';
    if (pnlEl) {
      pnlEl.className = 'phc-pnl ' + dir;
      pnlEl.textContent = fmtPaperSignedKrw(s.realized);
    }
    if (subEl) {
      subEl.textContent = s.count ? ('매수 ' + s.buyCount + ' · 매도 ' + s.sellCount) : '아직 거래내역이 없어요';
    }
  }

  function isTradeHistoryOpen() {
    return !!tradeHistoryOpen;
  }

  // 거래내역 1건을 상세보기 모달 행 HTML 로
  function renderTradeHistoryRow(r) {
    var us = r.market === 'us';
    var isSell = r.side === 'sell';
    var sideCls = isSell ? 'sell' : 'buy';
    var priceTxt = fmtNum(Math.round(r.priceKrw)) + '원' +
      (us ? ' (' + fmtUsd(r.priceLocal) + ')' : '');
    var body = '';
    // 💸 v1.10.0: 수수료·세금 내역 (기록에 있을 때만 — OFF 로 거래한 기록은 표시하지 않음)
    var feeKrw = Number(r.feeKrw) || 0, taxKrw = Number(r.taxKrw) || 0;
    var feeLocal = Number(r.feeLocal) || 0;
    var feeTxt = us ? fmtUsd(feeLocal) + ' (≈ ' + fmtNum(Math.round(feeKrw)) + '원)' : fmtNum(Math.round(feeKrw)) + '원';
    var taxTxt = fmtNum(Math.round(taxKrw)) + '원';
    var feeLine = '';
    if (feeKrw > 0 || taxKrw > 0) {
      if (isSell) {
        feeLine = '<div class="th-line th-fee">수수료 ' + esc(feeTxt) +
          (taxKrw > 0 ? ' · 거래세 ' + esc(taxTxt) : '') +
          ' · 실수령 ' + esc(fmtNum(Math.round(Number(r.totalKrw) - feeKrw - taxKrw)) + '원') + '</div>';
      } else {
        feeLine = '<div class="th-line th-fee">수수료 ' + esc(feeTxt) +
          ' · 총 결제 ' + esc(fmtNum(Math.round(Number(r.totalKrw) + feeKrw)) + '원') + '</div>';
      }
    }
    if (isSell) {
      var avgTxt = fmtNum(Math.round(r.avgBuyKrw)) + '원' +
        (us ? ' (' + fmtUsd(r.avgBuyLocal) + ')' : '');
      var pnl = Number(r.pnlKrw) || 0;
      var roi = r.roiPct == null ? 0 : Number(r.roiPct);
      var pdir = pnl > 0 ? 'up' : pnl < 0 ? 'down' : 'flat';
      var sign = pnl > 0 ? '+' : pnl < 0 ? '-' : '';
      var pnlText = sign + Math.abs(roi).toFixed(2) + '% (' + sign +
        fmtNum(Math.abs(Math.round(pnl))) + '원' +
        (pnl > 0 ? ' 수익' : pnl < 0 ? ' 손실' : '') + ')';
      body =
        '<div class="th-line">매수 평균가 ' + esc(avgTxt) + ' → 매도가 ' + esc(priceTxt) + ' · ' + fmtNum(r.qty) + '주</div>' +
        feeLine +
        '<div class="th-pnl-row">' +
          '<span class="th-pnl ' + pdir + '">' + esc(pnlText) + '</span>' +
          '<span class="th-total">총 ' + fmtNum(Math.round(r.totalKrw)) + '원' +
            (us ? ' (' + fmtUsd(r.totalLocal) + ')' : '') + '</span>' +
        '</div>';
    } else {
      body =
        '<div class="th-line">매수가 ' + esc(priceTxt) + ' · ' + fmtNum(r.qty) + '주 · 총 ' +
          fmtNum(Math.round(r.totalKrw)) + '원' + (us ? ' (' + fmtUsd(r.totalLocal) + ')' : '') + ' 매수</div>' + feeLine;
    }
    /* ✏️ v2.1.5: 종목명 영역을 누르면 해당 종목 상세(차트 + 매수/매도 주문 창)로 이동 */
    return '<div class="th-row ' + sideCls + '" data-th-ts="' + esc(r.ts) + '" data-th-side="' + sideCls + '">' +
      '<div class="th-row-head">' +
        '<button type="button" class="th-open-btn" data-th-code="' + esc(r.code) + '" data-th-market="' + (us ? 'US' : 'KR') + '" data-th-name="' + esc(r.name) + '" aria-label="' + esc(r.name) + ' 종목 상세 보기">' +
          '<span class="th-name-row">' +
            '<span class="th-name">' + esc(r.name) + '</span>' +
            '<span class="pdm-badge' + (us ? ' us' : '') + '">' + esc(r.exchangeLabel) + '</span>' +
            '<span class="th-side ' + sideCls + '">' + (isSell ? '매도' : '매수') + '</span>' +
            '<span class="th-open-arrow">›</span>' +
          '</span>' +
        '</button>' +
        '<span class="th-time">' + esc(fmtHistoryWhen(r.ts)) + '</span>' +
      '</div>' +
      '<div class="th-row-body">' + body + '</div>' +
    '</div>';
  }

  /* ✏️ v2.1.5: 거래내역 행 클릭 → 시장 맞추고 종목 상세(차트 · 매수/매도 주문 창) 열기 */
  function openTradeHistoryStock(code, market, name) {
    var c = String(code == null ? '' : code).trim().toUpperCase();
    if (!c) return false;
    var us = String(market == null ? '' : market).toUpperCase() === 'US';
    var targetMarket = us ? 'US' : 'KR';
    closeTradeHistoryModal();
    if (targetMarket !== currentMarket) switchMarket(targetMarket);
    setActiveTab('paper');
    openDetail(c, name || c, us ? '미국' : '');
    return true;
  }
  function onTradeHistoryListClick(e) {
    var t = e && e.target;
    var el = t && t.closest ? t.closest('[data-th-code]') : null;
    if (!el) return;
    openTradeHistoryStock(el.getAttribute('data-th-code'), el.getAttribute('data-th-market'), el.getAttribute('data-th-name'));
  }

  // #tradeHistoryModal — 1개월씩 보는 거래내역 상세보기 (◀ ▶ 달 이동 · 전체/매수/매도 필터)
  function renderTradeHistoryModal() {
    var sumEl = document.getElementById('tradeHistorySummary');
    var listEl = document.getElementById('tradeHistoryList');
    var cntEl = document.getElementById('tradeHistoryCount');
    var lblEl = document.getElementById('thMonthLabel');
    var headEl = document.getElementById('thListHead');
    if (!sumEl || !listEl) return;
    if (!tradeHistoryMonth) tradeHistoryMonth = defaultHistoryMonth();
    var monthKey = tradeHistoryMonth;
    var monthLabel = historyMonthLabel(monthKey);
    if (lblEl) lblEl.textContent = monthLabel;

    // 선택한 달 전체 거래(필터와 무관) — 달별 거래 건수 · 실현 손익 합계
    var monthTrades = historyEntriesForMonth(monthKey, 'all');
    var monthRealized = 0;
    monthTrades.forEach(function (r) { if (r.side === 'sell') monthRealized += Number(r.pnlKrw) || 0; });
    var total = paperHistorySummary();
    var mr = Math.round(monthRealized);
    var mdir = mr > 0 ? 'up' : mr < 0 ? 'down' : 'flat';
    var tr = Math.round(total.realized);
    var tdir = tr > 0 ? 'up' : tr < 0 ? 'down' : 'flat';

    sumEl.innerHTML =
      '<div class="pdm-sum-grid">' +
        '<div class="pdm-sum-item"><div class="pdm-sum-l">' + esc(monthLabel) + ' 거래 건수</div>' +
          '<div class="pdm-sum-v" id="thMonthCount">' + monthTrades.length + '건</div></div>' +
        '<div class="pdm-sum-item"><div class="pdm-sum-l">' + esc(monthLabel) + ' 실현 손익</div>' +
          '<div class="pdm-sum-v ' + mdir + '" id="thMonthPnl">' + fmtPaperRealizedText(monthRealized) + '</div></div>' +
      '</div>' +
      '<div class="th-total-line">전체 누적 실현 손익 <b id="thTotalPnl" class="' + tdir + '">' +
        fmtPaperSignedKrw(total.realized) + '</b> · 전체 거래 <b id="thTotalCount">' + total.count + '건</b>' +
        ' <span class="th-total-sub">(매수 ' + total.buyCount + ' · 매도 ' + total.sellCount + ')</span></div>';

    // 필터 버튼 상태
    var filterBtns = { all: 'btnThFilterAll', buy: 'btnThFilterBuy', sell: 'btnThFilterSell' };
    Object.keys(filterBtns).forEach(function (k) {
      var b = document.getElementById(filterBtns[k]);
      if (!b) return;
      var on = tradeHistoryFilter === k;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    var rows = historyEntriesForMonth(monthKey, tradeHistoryFilter);
    if (cntEl) cntEl.textContent = rows.length + '건';
    if (headEl) headEl.textContent = monthLabel + ' 거래 내역' +
      (tradeHistoryFilter === 'buy' ? ' · 매수' : tradeHistoryFilter === 'sell' ? ' · 매도' : '');

    if (!monthTrades.length) {
      listEl.innerHTML = '<div class="pdm-empty">이 달에는 거래내역이 없어요</div>';
      return;
    }
    if (!rows.length) {
      listEl.innerHTML = '<div class="pdm-empty">' +
        (tradeHistoryFilter === 'buy' ? '이 달에는 매수 거래가 없어요' : '이 달에는 매도 거래가 없어요') + '</div>';
      return;
    }
    var html = '';
    rows.forEach(function (r) { html += renderTradeHistoryRow(r); });
    listEl.innerHTML = html;
  }

  function openTradeHistoryModal() {
    var el = document.getElementById('tradeHistoryModal');
    if (!el) return;
    tradeHistoryMonth = defaultHistoryMonth();
    tradeHistoryFilter = 'all';
    tradeHistoryOpen = true;
    renderTradeHistoryModal();
    el.classList.remove('hidden');
  }

  function closeTradeHistoryModal() {
    tradeHistoryOpen = false;
    var el = document.getElementById('tradeHistoryModal');
    if (el) el.classList.add('hidden');
  }

  function onTradeHistoryMonthShift(delta) {
    tradeHistoryMonth = shiftHistoryMonth(tradeHistoryMonth || defaultHistoryMonth(), delta);
    renderTradeHistoryModal();
  }

  function onTradeHistoryFilterClick(filter) {
    tradeHistoryFilter = (filter === 'buy' || filter === 'sell') ? filter : 'all';
    renderTradeHistoryModal();
  }

  // 모의투자 손익 상세보기 모달 (#paperDetailModal) — 카드 클릭 시 열림
  function isPaperDetailOpen() {
    return !!paperDetailOpen;
  }

  function renderPaperDetailModal() {
    var sumEl = document.getElementById('paperDetailSummary');
    var listEl = document.getElementById('paperDetailList');
    var cntEl = document.getElementById('paperDetailCount');
    if (!sumEl || !listEl) return;
    var s = paperTotalSummary();
    var dr = Math.round(s.diff);
    var dir = dr > 0 ? 'up' : dr < 0 ? 'down' : 'flat';
    var diffText = dr === 0 ? '0원' : (dr > 0 ? '+' : '') + fmtNum(dr) + '원';
    var pctText = (dr === 0 || Math.abs(s.pct) < 0.005) ? '0.00%' : ((s.pct > 0 ? '+' : '') + s.pct.toFixed(2) + '%');
    sumEl.innerHTML =
      '<div class="pdm-sum-grid">' +
        '<div class="pdm-sum-item"><div class="pdm-sum-l">총 투자금액 (국장 · 미장)</div><div class="pdm-sum-v" id="pdmCost">' + fmtNum(Math.round(s.cost)) + '원</div></div>' +
        '<div class="pdm-sum-item"><div class="pdm-sum-l">총 평가금액</div><div class="pdm-sum-v" id="pdmVal">' + fmtNum(Math.round(s.val)) + '원</div></div>' +
        '<div class="pdm-sum-item"><div class="pdm-sum-l">총 손익금액</div><div class="pdm-sum-v ' + dir + '" id="pdmDiff">' + diffText + '</div></div>' +
        '<div class="pdm-sum-item"><div class="pdm-sum-l">총 수익률</div><div class="pdm-sum-v ' + dir + '" id="pdmPct">' + pctText + '</div></div>' +
      '</div>';
    if (cntEl) cntEl.textContent = s.count + '종목';
    if (!s.count) {
      listEl.innerHTML = '<div class="pdm-empty">아직 보유한 투자 종목이 없어요.</div>';
      return;
    }
    var html = '';
    paper.holdings.forEach(function (h) {
      var q = paperQuoteFor(h.code);
      var price = (q && q.price != null) ? q.price : h.avg;
      var rate = paperKrwRate(h.ccy);
      var cost = h.avg * h.qty * rate;
      var val = price * h.qty * rate;
      var diff = val - cost;
      var pp = cost > 0 ? diff / cost * 100 : 0;
      var r = Math.round(diff);
      var d = r > 0 ? 'up' : r < 0 ? 'down' : 'flat';
      var badge = normalizePaperMarketLabel(h);
      var isUsd = h.ccy === 'USD';
      // 📊 v2.1.7: 손익 상세 창에서도 현재 평단가 표기 (국내 원 · 미국 달러)
      var avgTxt = isUsd ? fmtUsd(h.avg) : (fmtNum(Math.round(h.avg)) + '원');
      /* 📈 v2.1.9: 손익 상세 각 종목에 현재 주가 표시 — 국내 원화 · 미국 달러(원화 환산 병기), 시세가 없으면 — */
      var hasQuote = !!(q && q.price != null && isFinite(Number(q.price)));
      var priceHtml = !hasQuote ? '—'
        : (isUsd ? (fmtUsd(price) + (rate > 0 ? ' <span class="pdm-price-krw">(≈ ' + fmtNum(Math.round(price * rate)) + '원)</span>' : ''))
                 : (fmtNum(Math.round(price)) + '원'));
      html += '<button type="button" class="pdm-row" data-paper-detail-code="' + esc(h.code) + '">' +
        '<div class="pdm-main">' +
          '<div class="pdm-name-row"><span class="pdm-name">' + esc(h.name) + '</span>' +
            '<span class="pdm-badge' + (isUsd ? ' us' : '') + '">' + esc(badge) + '</span></div>' +
          '<div class="pdm-sub">보유 ' + fmtNum(h.qty) + '주 · 평단 ' + avgTxt + ' · 투자 ' + fmtNum(Math.round(cost)) + '원' +
            (isUsd ? ' (' + fmtUsd(h.avg * h.qty) + ')' : '') + '</div>' +
          '<div class="pdm-price">현재가 <b class="pdm-price-val">' + priceHtml + '</b></div>' +
        '</div>' +
        '<div class="pdm-right">' +
          '<div class="pdm-ret ' + d + '">' + fmtPaperPl(diff, pp) + '</div>' +
          '<div class="pdm-eval">평가 ' + fmtNum(Math.round(val)) + '원</div>' +
        '</div></button>';
    });
    listEl.innerHTML = html;
  }

  function openPaperDetailModal() {
    var el = document.getElementById('paperDetailModal');
    if (!el) return;
    renderPaperDetailModal();
    paperDetailOpen = true;
    el.classList.remove('hidden');
  }

  function closePaperDetailModal() {
    paperDetailOpen = false;
    var el = document.getElementById('paperDetailModal');
    if (el) el.classList.add('hidden');
  }

  function onPaperDetailListClick(e) {
    var row = e && e.target && e.target.closest ? e.target.closest('.pdm-row') : null;
    if (!row) return;
    var code = row.getAttribute('data-paper-detail-code');
    closePaperDetailModal();
    if (code) openPaperHoldingDetail(code);
  }

  // 모의투자 화면 상단 한국장/미국장 전환 버튼 (#paperMarketToggle)
  function renderPaperMarketToggle() {
    var kr = document.getElementById('btnPaperMarketKR');
    var us = document.getElementById('btnPaperMarketUS');
    if (kr) {
      kr.classList.toggle('active', currentMarket === 'KR');
      kr.setAttribute('aria-pressed', currentMarket === 'KR' ? 'true' : 'false');
    }
    if (us) {
      us.classList.toggle('active', currentMarket === 'US');
      us.setAttribute('aria-pressed', currentMarket === 'US' ? 'true' : 'false');
    }
  }

  // 모의투자 화면 안에서 한국장/미국장 전환 (모의투자 화면 유지 · 지수 바·보유 내역 함께 전환)
  function onPaperMarketClick(market) {
    var target = market === 'US' ? 'US' : 'KR';
    if (target !== currentMarket) {
      switchMarket(target); // applyMarketState 가 activeTab 을 시장별 저장값으로 되돌리므로
      setActiveTab('paper'); // 모의투자 화면을 다시 연다(지수 바·보유 내역이 새 시장 기준으로 갱신)
    } else {
      renderPaper();
    }
    renderPaperMarketToggle();
  }

  function renderPaper() {
    var cashEl = document.getElementById('walletCash');
    if (!cashEl) return;
    cashEl.textContent = fmtNum(Math.round(paper.cash)) + '원';
    var usdEl = document.getElementById('walletUsd');
    if (usdEl) usdEl.textContent = fxCache.rate ? ('≈ ' + fmtUsd(paper.cash / fxCache.rate)) : '';
    var needUsd = paper.holdings.some(function (h) { return h.ccy === 'USD'; });
    if (needUsd && !fxCache.rate) fetchUsdKrw(false);

    var holdVal = 0, holdCost = 0;
    paper.holdings.forEach(function (h) {
      holdVal += paperHoldingValueKrw(h);
      holdCost += h.avg * h.qty * paperKrwRate(h.ccy);
    });
    var total = paper.cash + holdVal;
    var totEl = document.getElementById('walletTotal');
    if (totEl) totEl.textContent = fmtNum(Math.round(total)) + '원';
    var principal = (paper.principal == null || !isFinite(Number(paper.principal))) ? PAPER_START : Number(paper.principal);
    var ret = total - principal;
    var rp = principal > 0 ? ret / principal * 100 : 0;
    var retEl = document.getElementById('walletReturn');
    if (retEl) {
      var rcls = ret > 0 ? 'up' : ret < 0 ? 'down' : '';
      retEl.innerHTML = '수익률 <b class="' + rcls + '">' + (ret > 0 ? '+' : '') +
        fmtNum(Math.round(ret)) + '원 (' + (rp > 0 ? '+' : '') + rp.toFixed(2) + '%)</b>';
    }
    renderPendingCharge();
    renderPaperMarketToggle();
    renderPaperTotalSummary();
    renderPaperHistoryCard();
    renderDrawerPnlCalSummary();
    if (isPaperDetailOpen()) renderPaperDetailModal();
    if (isTradeHistoryOpen()) renderTradeHistoryModal();
    if (isPnlCalendarOpen()) renderPnlCalendar();

    var drawerSub = document.getElementById('drawerPaperSummary');
    if (drawerSub) {
      var ddiff = holdVal - holdCost;
      var dpp = holdCost > 0 ? ddiff / holdCost * 100 : 0;
      drawerSub.textContent = '총 자산 ' + fmtNum(Math.round(total)) + '원 · ' +
        (paper.holdings.length ? fmtPaperPl(ddiff, dpp) : '보유 종목 없음');
    }

    var box = document.getElementById('paperHoldings');
    if (!box) return;
    // 📊 v1.10.2: 보유 종목 카드를 도넛 차트 통합 카드로 교체 (한국/미국 구분 없이 전체 보유 종목 + 원화 예수금)
    box.innerHTML = portfolioCardHtml(computePortfolioAllocation());
  }

  function setWalletMsg(text, cls) {
    var el = document.getElementById('walletMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'wallet-msg' + (cls ? ' ' + cls : '');
  }

  function renderPendingCharge() {
    var el = document.getElementById('walletPending');
    if (el) el.textContent = fmtNum(pendingCharge) + '원';
    var ok = document.getElementById('btnSeedConfirm');
    if (ok) {
      ok.disabled = pendingCharge <= 0;
      try { ok.style.opacity = pendingCharge > 0 ? '1' : '0.4'; } catch (e) {}
    }
    // v1.7.1: 충전 예정 금액이 0원일 때는 ‘되돌리기’ 버튼 비활성화
    var clr = document.getElementById('btnSeedClear');
    if (clr) {
      clr.disabled = pendingCharge <= 0;
      try { clr.style.opacity = pendingCharge > 0 ? '1' : '0.4'; } catch (e) {}
    }
  }

  function paperPrincipalValue() {
    return (paper.principal == null || !isFinite(Number(paper.principal))) ? PAPER_START : Number(paper.principal);
  }

  function seedRemainCharge() {
    return Math.max(0, SEED_MAX_CHARGE - paperPrincipalValue() - pendingCharge);
  }

  function setSeedLimitMsg(remain) {
    if (remain <= 0) {
      setWalletMsg(SEED_MAX_MSG + ' 이미 최대 한도까지 충전했어요. 초기화하면 다시 충전할 수 있어요.', 'warn');
    } else {
      setWalletMsg(SEED_MAX_MSG + ' ' + fmtNum(remain) + '원까지 더 충전할 수 있어요.', 'warn');
    }
  }

  // v1.7.1: 충전 예정 금액을 0원으로 되돌리기 — 확인 전 예정 금액만 비우고 지갑의 현금·원금은 그대로 둔다
  function clearPendingCharge() {
    if (pendingCharge <= 0) {
      pendingCharge = 0;
      renderPendingCharge();
      setWalletMsg('충전 예정 금액이 0원입니다.', 'warn');
      return;
    }
    pendingCharge = 0;
    renderPendingCharge();
    setWalletMsg('충전 예정 금액을 0원으로 되돌렸어요.', 'ok');
    resetArmed = false;
    var rb = document.getElementById('btnPaperReset');
    if (rb) rb.textContent = '초기화';
  }

  function onSeedClick(amount) {
    var amt = Number(amount) || 0;
    if (amt === 0) return;
    if (amt < 0) {
      // v1.7.1: 마이너스(-) 버튼 — 충전 예정에서 감액하되 0원 미만으로는 내려가지 않는다
      if (pendingCharge <= 0) {
        pendingCharge = 0;
        renderPendingCharge();
        setWalletMsg('충전 예정 금액이 0원입니다.', 'warn');
        return;
      }
      pendingCharge = Math.max(0, pendingCharge + amt);
      renderPendingCharge();
      if (pendingCharge <= 0) setWalletMsg('충전 예정 금액이 0원입니다.', 'warn');
      else setWalletMsg('확인을 누르면 충전돼요.', '');
      resetArmed = false;
      var rbm = document.getElementById('btnPaperReset');
      if (rbm) rbm.textContent = '초기화';
      return;
    }
    var remain = seedRemainCharge();
    if (amt > remain) {
      // v2.0.9: 최대 충전금액 3천만 원 한도 — 누적 원금 + 충전 예정 + 이번 금액이 3천만 원을 넘으면 막는다
      setSeedLimitMsg(remain);
      return;
    }
    pendingCharge += amt;
    renderPendingCharge();
    setWalletMsg('확인을 누르면 충전돼요.', '');
    resetArmed = false;
    var rb = document.getElementById('btnPaperReset');
    if (rb) rb.textContent = '초기화';
  }

  function confirmSeedCharge() {
    if (pendingCharge <= 0) return;
    var curPrincipal = paperPrincipalValue();
    if (curPrincipal + pendingCharge > SEED_MAX_CHARGE) {
      // v2.0.9: 한도(3천만 원)를 넘는 충전은 확정하지 않고 막는다
      pendingCharge = 0;
      renderPendingCharge();
      setSeedLimitMsg(seedRemainCharge());
      return;
    }
    var added = pendingCharge;
    pendingCharge = 0;
    renderPendingCharge();
    paper.cash += added;
    paper.principal = curPrincipal + added;
    savePaper();
    renderPaper();
    setWalletMsg(fmtNum(added) + '원을 충전했어요. 총 충전금 ' + fmtNum(Math.round(paper.principal)) + '원', 'ok');
    notifyChargeComplete(added);   // v1.5.8: 실제 충전이 완료됐을 때만 알림 + 목소리 (pendingCharge <= 0 은 위에서 return)
    resetArmed = false;
    var rb = document.getElementById('btnPaperReset');
    if (rb) rb.textContent = '초기화';
  }

  /* ---------- 모의투자 ‘초기화’ 확인 팝업 (v1.5.9) ----------
   * `초기화` 버튼을 누르면 바로 초기화하지 않고 앱 내 확인 팝업(#modal)을 띄운다.
   * ‘확인’을 눌렀을 때만 보유 종목·현금·원금·거래내역을 모두 초기화(현금·원금 0원)하고,
   * ‘취소’·배경 탭·뒤로가기는 아무 것도 바꾸지 않고 창만 닫는다. */
  var PAPER_RESET_CONFIRM_MSG = '현재 매수한 종목이 전체 초기화 되고 투자금액이 0원으로 초기화 되며, 수익률 랭킹 기록도 함께 사라집니다. 그래도 하시겠습니까?';
  var paperResetPending = false;

  function onPaperResetClick() {
    if (paperResetPending) return;   // 확인 팝업이 이미 떠 있으면 중복 무시
    paperResetPending = true;
    // 🔒 v2.0.9: 실수 방지 입력 잠금 — 입력칸에 정확히 '초기화'를 입력해야 빨간 [초기화] 버튼이 활성화된다
    confirmDialog(PAPER_RESET_CONFIRM_MSG, '초기화', {
      requireText: '초기화',
      hint: "진행하려면 아래에 '초기화'를 입력해 주세요.",
    }).then(function (ok) {
      paperResetPending = false;
      if (!ok) return;   // 취소 · 배경 탭 · 뒤로가기 → 아무 변경 없이 창만 닫힘
      applyPaperReset();
    });
  }

  // ‘확인’을 누른 뒤에만 실행: 보유 종목·현금·원금(0원)·거래내역 모두 초기화
  // (v1.6.6: 앱 최초 실행 기본 시작 자금도 0원 — 초기화 후와 마찬가지로 시드머니 충전으로 시작)
  function applyPaperReset() {
    resetArmed = false;
    if (resetTimer) { clearTimeout(resetTimer); resetTimer = null; }
    pendingCharge = 0;
    renderPendingCharge();
    paper = { cash: 0, principal: 0, holdings: [] };
    savePaper();
    clearPaperHistory();   // v1.5.9: 초기화 시 주식 거래내역도 함께 지운다
    tradeHistoryMonth = null;
    renderPaper();
    var b = document.getElementById('btnPaperReset');
    if (b) b.textContent = '초기화';
    setWalletMsg('모의투자를 전체 초기화했어요. 시드머니를 충전해 다시 시작해 보세요.', 'ok');
    // v1.5.9: 초기화 확인이 완료된 직후에만 알림 + 목소리 안내(trade_reset.mp3)
    notifyTradeNative('reset', '초기화 완료되었습니다.', '보유 종목과 투자금액이 0원으로 초기화되었습니다');
  }

  var paperQuotesPromise = null;
  function refreshPaperQuotes() {
    // v1.6.8: 자동 갱신이 5초로 짧아져 진행 중 요청이 겹치지 않도록 가드
    if (paperQuotesPromise) return paperQuotesPromise;
    var kr = [], us = [];
    paper.holdings.forEach(function (h) {
      var arr = h.ccy === 'USD' ? us : kr;
      if (arr.indexOf(h.code) < 0) arr.push(h.code);
    });
    // v1.8.0: 미체결 예약 주문 · 목표가 알림 종목도 함께 조회
    pendingOrders.forEach(function (o) {
      var arr = o.market === 'US' ? us : kr;
      if (arr.indexOf(o.code) < 0) arr.push(o.code);
    });
    Object.keys(priceAlerts).forEach(function (pc) {
      var arr = priceAlerts[pc].market === 'US' ? us : kr;
      if (arr.indexOf(pc) < 0) arr.push(pc);
    });
    var jobs = [];
    if (kr.length) {
      jobs.push(fetchQuotesRaw(kr, 'KR').then(function (map) {
        Object.keys(map).forEach(function (k) { paperQuotes[k] = map[k]; });
        cacheWidgetQuotes(map, 'KR');
      }, function () {}));
    }
    if (us.length) {
      jobs.push(fetchQuotesRaw(us, 'US').then(function (map) {
        Object.keys(map).forEach(function (k) { paperQuotes[k] = map[k]; });
        cacheWidgetQuotes(map, 'US');
      }, function () {}));
      jobs.push(fetchUsdKrw(false));
    }
    paperQuotesPromise = Promise.all(jobs).then(function () {
      checkPendingOrders(paperQuotes);
      checkPriceAlerts(paperQuotes, null);
      renderPaper();
      syncWidgetDataNative(true);   // 📱 v1.10.0: 보유 종목·환율 변동 → 위젯 모의투자 요약 갱신
    }, function () { renderPaper(); }).then(function () {
      paperQuotesPromise = null;
    });
    return paperQuotesPromise;
  }

  // 보유 종목·예약 주문·목표가 알림이 있을 때만 시세(미국 보유 시 환율 포함)를 다시 불러와 요약 카드를 갱신한다.
  // activeTab 과 무관하게 메인 화면 요약 카드가 항상 최신 시세를 쓰도록 호출된다.
  function refreshPaperQuotesIfHeld(forceFx) {
    var hasHold = !!(paper && paper.holdings && paper.holdings.length);
    var hasOrders = pendingOrders.length > 0;
    var hasAlerts = Object.keys(priceAlerts).length > 0;
    if (!hasHold && !hasOrders && !hasAlerts) return null;
    var needUsd = (paper.holdings || []).some(function (h) { return h.ccy === 'USD'; }) ||
      pendingOrders.some(function (o) { return o.market === 'US'; }) ||
      Object.keys(priceAlerts).some(function (pc) { return priceAlerts[pc].market === 'US'; });
    if (needUsd) fetchUsdKrw(!!forceFx);
    return refreshPaperQuotes();
  }

  function openPaperHoldingDetail(code) {
    var h = findHolding(code);
    if (!h) return;
    var targetMarket = h.ccy === 'USD' ? 'US' : 'KR';
    if (targetMarket !== currentMarket) {
      switchMarket(targetMarket);
      setActiveTab('paper');
    }
    openDetail(h.code, h.name, h.market || (targetMarket === 'US' ? '미국' : ''));
  }

  function onPaperHoldingsClick(e) {
    var t = e && e.target;
    /* 🔗 v2.1.9: 도넛 가운데 최대 비중 종목명 → 종목 상세 이동 */
    var sl = t && t.closest ? t.closest('[data-sl-code]') : null;
    if (sl) { onStockLinkClick(e); return; }
    var row = t && t.closest ? t.closest('.paper-holding') : null;
    if (!row) return;
    openPaperHoldingDetail(row.getAttribute('data-paper-code'));
  }

  function paperQty() {
    var el = document.getElementById('tradeQty');
    var v = el ? parseInt(el.value, 10) : 1;
    return (isNaN(v) || v < 1) ? 0 : v;
  }

  // ⏱ v2.1.6: 시세 가격을 시장 단위로 정규화 (국내 반올림 · 미국 소수 둘째 자리)
  function normTradePrice(v, us) {
    if (v == null || !isFinite(v) || v <= 0) return null;
    var p = us ? Math.round(v * 100) / 100 : Math.round(v);
    return (isFinite(p) && p > 0) ? p : null;
  }

  // ⏱ v2.1.6: 현재 시세(q.price) 기준 체결 단가 — 즉시 체결·예약 체결 모두 이 가격으로만 체결한다.
  function tradeExecPrice(q, us) {
    if (!q || q.price == null) return null;
    return normTradePrice(q.price, us === undefined ? isUS() : !!us);
  }

  // 주문 단가(희망 매수가·매도가) — 예약 주문에서만 사용자가 입력한 단가를 쓰고,
  // ⏱ v2.1.6: 즉시 체결은 입력값과 관계없이 항상 현재 시세(q.price)를 쓴다 (지정가 펌핑 방지).
  function tradePriceVal() {
    if (orderMode !== 'reserved') {
      var qNow = currentCode ? quotes[currentCode] : null;
      var execNow = tradeExecPrice(qNow);
      if (execNow != null) return execNow;
    }
    var el = document.getElementById('paperPriceInput');
    var v = el ? num(el.value) : null;
    if (v == null || !isFinite(v) || v <= 0) {
      var q = currentCode ? quotes[currentCode] : null;
      v = (q && q.price != null) ? q.price : null;
    }
    if (v == null || !isFinite(v) || v <= 0) return null;
    return isUS() ? Math.round(v * 100) / 100 : Math.round(v);
  }

  function tradeAmtVal() {
    var el = document.getElementById('paperAmountInput');
    var v = el ? num(el.value) : null;
    return (v == null || !isFinite(v) || v < 0) ? null : v;
  }

  function fmtTradePriceInput(v) { return isUS() ? fmtNumberFixed(v, 2) : String(Math.round(v)); }
  function fmtTradeAmountInput(v) { return isUS() ? fmtNumberFixed(v, 2) : String(Math.round(v)); }
  function fmtNumberFixed(v, d) {
    var f = Math.pow(10, d || 0);
    return (Math.round(v * f) / f).toFixed(d || 0);
  }

  // 수량 → 금액 = 단가 × 수량
  function syncAmountFromQty() {
    var el = document.getElementById('paperAmountInput');
    if (!el) return;
    var price = tradePriceVal();
    var n = paperQty();
    el.value = (price != null && n > 0) ? fmtTradeAmountInput(price * n) : '';
  }

  // 금액 → 수량 = floor(금액 ÷ 단가)
  function syncQtyFromAmount() {
    var el = document.getElementById('tradeQty');
    if (!el) return;
    var price = tradePriceVal();
    var amt = tradeAmtVal();
    var q = (price != null && price > 0 && amt != null) ? Math.floor(amt / price) : 0;
    if (!isFinite(q) || q < 0) q = 0;
    el.value = String(q);
  }

  function resetTradeUI() {
    var sec = document.getElementById('secTrade');
    if (sec) sec.classList.add('hidden');
    var qty = document.getElementById('tradeQty');
    if (qty) qty.value = '1';
    var pEl = document.getElementById('paperPriceInput');
    if (pEl) pEl.value = '';
    var aEl = document.getElementById('paperAmountInput');
    if (aEl) aEl.value = '';
    tradePriceEdited = false;
    tradeEditSource = 'qty';
    orderMode = 'instant';            // v1.8.0: 종목을 열 때마다 주문 방식은 즉시 체결로 돌아간다
    sellReserveKind = 'takeProfit';
    var msg = document.getElementById('tradeMsg');
    if (msg) { msg.textContent = ''; msg.className = 'trade-msg'; }
    renderTradeModeUI();
    renderPriceAlertUI(true);
  }

  function updateTradeUI() {
    var sec = document.getElementById('secTrade');
    if (!sec) return;
    var q = currentCode ? quotes[currentCode] : null;
    if (!currentCode || !q || q.price == null) { sec.classList.add('hidden'); return; }
    sec.classList.remove('hidden');
    var us = isUS();
    // 주문 단가: 예약 주문에서 사용자가 직접 수정하지 않았으면 현재가로 따라간다.
    // ⏱ v2.1.6: 즉시 체결 모드는 항상 현재가 고정(읽기 전용)으로 유지한다.
    var pEl = document.getElementById('paperPriceInput');
    if (pEl && (orderMode !== 'reserved' || !tradePriceEdited)) {
      var autoPrice = fmtTradePriceInput(q.price);
      if (pEl.value !== autoPrice) pEl.value = autoPrice;
    }
    var h = findHolding(currentCode);
    var posEl = document.getElementById('tradePos');
    if (posEl) {
      posEl.textContent = h
        ? ('보유 ' + fmtNum(h.qty) + '주 · 평균 단가 ' + (h.ccy === 'USD' ? fmtUsd(h.avg) : fmtNum(h.avg) + '원'))
        : '아직 보유하지 않은 종목이에요';
    }
    var pUnit = document.getElementById('paperPriceUnit');
    if (pUnit) pUnit.textContent = us ? '$' : '원';
    var aUnit = document.getElementById('paperAmountUnit');
    if (aUnit) aUnit.textContent = us ? '$' : '원';
    // 단가가 바뀌면 마지막으로 수정한 쪽(수량↔금액)을 기준으로 반대쪽을 다시 계산한다.
    var price = tradePriceVal();
    if (tradeEditSource === 'amount') {
      var amtNow = tradeAmtVal();
      var qtyEl = document.getElementById('tradeQty');
      var qCalc = (price != null && amtNow != null) ? Math.floor(amtNow / price) : 0;
      if (qtyEl && qtyEl.value !== String(qCalc)) qtyEl.value = String(qCalc);
    } else {
      var nNow = paperQty();
      var aEl = document.getElementById('paperAmountInput');
      if (aEl) aEl.value = (price != null && nNow > 0) ? fmtTradeAmountInput(price * nNow) : '';
    }
    var costEl = document.getElementById('tradeCost');
    if (!costEl) return;
    var n = paperQty();
    if (n <= 0) { costEl.textContent = '수량을 1주 이상 입력해 주세요.'; return; }
    if (price == null || price <= 0) { costEl.textContent = '주문 단가를 1 이상 입력해 주세요.'; return; }
    if (us && !fxCache.rate) { costEl.textContent = '환율을 불러오는 중이에요…'; return; }
    var rate = us ? fxCache.rate : 1;
    var amtLocal = price * n;
    var amtKrw = amtLocal * rate;
    costEl.innerHTML = '단가 ' + (us ? fmtUsd(price) : fmtNum(price) + '원') + ' × ' + fmtNum(n) + '주 · 예상 금액 <b>' +
      fmtNum(Math.round(amtKrw)) + '원</b>' + (us ? ' <span>(' + fmtUsd(amtLocal) + ')</span>' : '') +
      tradeFeeHtml(us, 'buy', amtLocal, amtKrw, rate);
  }

  // 빠른 금액 버튼: 매수 가능 현금(원화 지갑)의 pct% 로 수량을 채운다.
  // v1.10.0: 수수료 반영 ON 이면 매수 수수료를 고려해 잔고 초과가 나지 않도록 수량을 계산한다.
  function applyTradeQuickPct(pct) {
    var price = tradePriceVal();
    if (price == null || price <= 0) return;
    var us = isUS();
    var rate = us ? fxCache.rate : 1;
    if (us && !rate) { setTradeMsg('환율을 불러오는 중이에요…', 'err'); return; }
    var avail = Math.floor(paper.cash / rate * 100) / 100;  // 시장 통화 기준 매수 가능 금액
    var feeMul = paperFeeEnabled ? (1 + (us ? US_PAPER_FEE_RATE : KR_PAPER_FEE_RATE)) : 1;
    var q = Math.floor(avail * (pct / 100) / (price * feeMul));
    if (!isFinite(q) || q < 0) q = 0;
    var qtyEl = document.getElementById('tradeQty');
    if (qtyEl) qtyEl.value = String(q);
    tradeEditSource = 'qty';
    syncAmountFromQty();
    updateTradeUI();
  }

  // 보유 전량 버튼: 보유 주수를 그대로 매도 수량으로 채운다.
  function applyTradeHeldAll() {
    var h = currentCode ? findHolding(currentCode) : null;
    if (!h || !h.qty) { setTradeMsg('보유 중인 종목이 아니에요', 'err'); return; }
    var qtyEl = document.getElementById('tradeQty');
    if (qtyEl) qtyEl.value = String(h.qty);
    tradeEditSource = 'qty';
    syncAmountFromQty();
    updateTradeUI();
    setTradeMsg('보유 ' + fmtNum(h.qty) + '주 전량을 매도 수량으로 채웠어요', '');
  }

  function setTradeMsg(text, cls) {
    var msg = document.getElementById('tradeMsg');
    if (!msg) return;
    msg.textContent = text;
    msg.className = 'trade-msg' + (cls ? ' ' + cls : '');
  }

  /* ---------- 주문 확인 모달 (#orderConfirmModal, v1.5.7) ----------
   * 매수·매도 버튼을 누르면 유효성 검사를 먼저 통과한 경우에만 확인 창을 띄우고,
   * ‘확인’을 눌러야 실제 체결한다. ‘취소’·배경 탭·뒤로가기는 체결 없이 닫기만 한다. */
  var orderConfirmResolve = null;

  function isOrderConfirmOpen() {
    var el = document.getElementById('orderConfirmModal');
    return !!el && !el.classList.contains('hidden');
  }

  function openOrderConfirm(ctx) {
    return new Promise(function (resolve) {
      orderConfirmResolve = resolve;
      var us = ctx.us;
      var buy = ctx.side === 'buy';
      var reserved = !!ctx.reserved;
      document.getElementById('ocmTitle').textContent = reserved
        ? (buy ? '예약 매수 확인' : '예약 매도 확인')
        : (buy ? '매수 확인' : '매도 확인');
      document.getElementById('ocmName').textContent = ctx.nm;
      var sideEl = document.getElementById('ocmSide');
      sideEl.textContent = reserved ? (buy ? '예약 매수' : (ctx.reserveKind === 'stopLoss' ? '예약 손절' : '예약 익절')) : (buy ? '매수' : '매도');
      sideEl.className = 'ocm-side ' + (buy ? 'buy' : 'sell');
      var priceLabel = buy ? '매수가' : '매도가';
      if (reserved) priceLabel = buy ? '지정가' : (ctx.reserveKind === 'stopLoss' ? '손절가' : '목표가');
      document.getElementById('ocmPriceLabel').textContent = priceLabel;
      document.getElementById('ocmPrice').textContent = us
        ? (fmtUsd(ctx.price) + ' (≈ ' + fmtNum(Math.round(ctx.price * ctx.rate)) + '원)')
        : (fmtNum(ctx.price) + '원');
      document.getElementById('ocmQty').textContent = fmtNum(ctx.n) + '주';
      document.getElementById('ocmTotal').textContent = fmtNum(Math.round(ctx.amtKrw)) + '원' +
        (us ? ' (' + fmtUsd(ctx.amtLocal) + ')' : '');
      // 💸 v1.10.0: 수수료·세금 반영 ON 이면 수수료·세금 줄과 총 결제/실수령 금액 줄을 보여 준다
      var fee = ctx.fee || calcPaperFee(us, ctx.side, ctx.amtLocal, ctx.amtKrw, ctx.rate || 1);
      var feeLine = document.getElementById('ocmFeeLine');
      var netLine = document.getElementById('ocmNetLine');
      if (fee && fee.enabled) {
        if (feeLine) feeLine.classList.remove('hidden');
        if (netLine) netLine.classList.remove('hidden');
        document.getElementById('ocmFeeLabel').textContent = buy ? '수수료' : '수수료·세금';
        document.getElementById('ocmFee').textContent = fmtPaperFeeText(us, ctx.side, fee);
        document.getElementById('ocmNetLabel').textContent = buy ? '총 결제 금액' : '실수령 금액';
        var netKrw = buy ? (ctx.amtKrw + fee.totalKrw) : (ctx.amtKrw - fee.totalKrw);
        var netLocal = buy ? (ctx.amtLocal + fee.feeLocal) : (ctx.amtLocal - fee.feeLocal - fee.taxLocal);
        document.getElementById('ocmNet').textContent = fmtNum(Math.round(netKrw)) + '원' +
          (us ? ' (' + fmtUsd(netLocal) + ')' : '');
      } else {
        if (feeLine) feeLine.classList.add('hidden');
        if (netLine) netLine.classList.add('hidden');
      }
      var ask;
      if (reserved) {
        if (buy) ask = '지정가 이하로 내려오면 자동 매수합니다. 예약 주문을 등록하시겠습니까?';
        else if (ctx.reserveKind === 'stopLoss') ask = '지정가 이하로 내려가면 자동 매도(손절)합니다. 예약 주문을 등록하시겠습니까?';
        else ask = '목표가 이상으로 오르면 자동 매도(익절)합니다. 예약 주문을 등록하시겠습니까?';
      } else {
        ask = buy ? '매수 하시겠습니까?' : '매도 하시겠습니까?';
      }
      document.getElementById('ocmAsk').textContent = ask;
      var okBtn = document.getElementById('ocmOk');
      okBtn.className = 'modal-btn ocm-ok ' + (buy ? 'buy' : 'sell');
      okBtn.textContent = reserved ? '예약 등록' : '확인';
      document.getElementById('orderConfirmModal').classList.remove('hidden');
    });
  }

  function closeOrderConfirm(confirmed) {
    var el = document.getElementById('orderConfirmModal');
    if (el) el.classList.add('hidden');
    var r = orderConfirmResolve;
    orderConfirmResolve = null;
    if (r) r(!!confirmed);
  }

  function doPaperTrade(side) {
    if (isOrderConfirmOpen()) return;   // 확인 창이 이미 떠 있으면 중복 무시
    var q = currentCode ? quotes[currentCode] : null;
    if (!currentCode || !q || q.price == null) return;
    // ⏸ v2.0.8: 시장이 휴장·장 마감(CLOSE)이면 즉시 매수/매도 차단 — 예약 주문만 가능
    if (orderMode !== 'reserved' && !isPaperMarketTradable(q)) {
      setTradeMsg(PAPER_MARKET_CLOSED_MSG, 'err');
      return;
    }
    // ⏱ v2.1.6: 즉시 체결은 무조건 현재 시장가(q.price)로만 체결한다. 예약 주문만 입력 단가를 쓴다.
    var price;
    if (orderMode !== 'reserved') {
      price = tradeExecPrice(q);
      if (price == null) { setTradeMsg('현재 시세를 불러오는 중이에요. 잠시 후 다시 시도해 주세요.', 'err'); return; }
    } else {
      price = tradePriceVal();   // 예약 주문: 사용자가 입력한 지정가/목표가
      if (price == null || price <= 0) { setTradeMsg('주문 단가를 1 이상 입력해 주세요', 'err'); return; }
    }
    var n = paperQty();
    if (n <= 0) { setTradeMsg('수량을 1주 이상 입력해 주세요', 'err'); return; }
    var us = isUS();
    if (us && !fxCache.rate) { setTradeMsg('환율을 못 불러왔어요. 잠시 후 다시 시도해 주세요.', 'err'); return; }
    var rate = us ? fxCache.rate : 1;
    var amtLocal = price * n;         // 주문 금액(시장 통화 = 단가 × 수량)
    var amtKrw = amtLocal * rate;
    var fee = calcPaperFee(us, side, amtLocal, amtKrw, rate);   // 💸 v1.10.0: 수수료·세금 (OFF 면 0)
    var needKrw = amtKrw + fee.totalKrw;   // 매수: 주문 금액 + 수수료
    var code = currentCode;
    var h = findHolding(code);
    var nm = detailName() || q.name || code;
    if (side === 'buy') {
      if (needKrw > paper.cash + 0.5) {
        setTradeMsg('현금이 부족해요 (필요 ' + fmtNum(Math.round(needKrw)) + '원, 보유 ' + fmtNum(Math.round(paper.cash)) + '원)', 'err');
        return;
      }
    } else {
      if (!h || h.qty < n) {
        setTradeMsg('매도할 수량이 부족해요 (보유 ' + (h ? fmtNum(h.qty) : 0) + '주)', 'err');
        return;
      }
    }
    var ctx = { side: side, code: code, nm: nm, price: price, n: n, us: us, rate: rate, amtLocal: amtLocal, amtKrw: amtKrw, fee: fee };
    // v1.8.0: 예약 주문 모드 — 주문 시 현금/보유 수량(기존 예약 주문 포함) 확인 → 확인 모달 → 예약 등록
    if (orderMode === 'reserved') {
      if (side === 'buy') {
        var availCash = paper.cash - reservedBuyCashKrw();
        if (needKrw > availCash + 0.5) {
          setTradeMsg('현금이 부족해요 (필요 ' + fmtNum(Math.round(needKrw)) + '원, 예약 주문 제외 사용 가능 ' + fmtNum(Math.round(Math.max(0, availCash))) + '원)', 'err');
          return;
        }
      } else {
        var heldQty = h ? h.qty : 0;
        var freeQty = heldQty - reservedSellQty(code);
        if (freeQty < n) {
          setTradeMsg('매도할 수량이 부족해요 (보유 ' + fmtNum(heldQty) + '주, 기존 예약 매도 ' + fmtNum(reservedSellQty(code)) + '주)', 'err');
          return;
        }
      }
      ctx.reserved = true;
      ctx.reserveKind = side === 'sell' ? sellReserveKind : 'limit';
      openOrderConfirm(ctx).then(function (ok) {
        if (!ok) return;   // 취소·배경 탭·뒤로가기 → 등록 없이 닫힘
        registerPendingOrder(ctx);
      });
      return;
    }
    openOrderConfirm(ctx).then(function (ok) {
      if (!ok) return;   // 취소·배경 탭·뒤로가기 → 아무 체결 없이 닫힘
      executePaperTrade(ctx);
    });
  }

  // 확인을 누른 뒤에만 실행되는 실제 모의투자 체결
  function executePaperTrade(ctx) {
    var q = quotes[ctx.code];
    // ⏸ v2.0.8: 즉시 체결은 시장이 거래 가능(OPEN · 거래 가능한 프리/애프터)일 때만 — 예약 주문 체결(ctx.reserved)은 통과
    if (!ctx.reserved && !isPaperMarketTradable(q || paperQuotes[ctx.code])) {
      setTradeMsg(PAPER_MARKET_CLOSED_MSG, 'err');
      return false;
    }
    var side = ctx.side, code = ctx.code, price = ctx.price, n = ctx.n, us = ctx.us;
    var amtLocal = ctx.amtLocal, amtKrw = ctx.amtKrw, nm = ctx.nm;
    var rate = ctx.rate || (us ? (fxCache.rate || 1) : 1);   // 체결 시점 적용 환율(국내는 1)
    var priceKrw = us ? price * rate : price;                 // 체결 단가(원화)
    var priceLabel = us ? fmtUsd(price) : fmtNum(price) + '원';
    var h = findHolding(code);
    // 💸 v1.10.0: 수수료·세금 반영 — 체결 시점 설정으로 계산 (OFF 면 모두 0)
    var fee = calcPaperFee(us, side, amtLocal, amtKrw, rate);
    if (side === 'buy') {
      var needKrw = amtKrw + fee.totalKrw;
      if (needKrw > paper.cash + 0.5) {   // 확인 창이 떠 있는 동안 잔액이 바뀐 경우 대비
        setTradeMsg('현금이 부족해요 (필요 ' + fmtNum(Math.round(needKrw)) + '원, 보유 ' + fmtNum(Math.round(paper.cash)) + '원)', 'err');
        return false;
      }
      paper.cash -= needKrw;
      if (h) {
        var totalQty = h.qty + n;
        // 매수 수수료(feeLocal, 시장 통화)를 평단에 포함 — 실현손익에도 자연스럽게 반영된다
        h.avg = (h.avg * h.qty + price * n + fee.feeLocal) / totalQty;
        h.qty = totalQty;
      } else {
        paper.holdings.push({
          code: code, name: nm, market: detailFallback.market || (q && q.marketName) || '',
          ccy: us ? 'USD' : 'KRW', qty: n, avg: (price * n + fee.feeLocal) / n
        });
        h = paper.holdings[paper.holdings.length - 1];
      }
      savePaper();
      if (q) paperQuotes[code] = q;
      // 📜 v1.5.9: 매수 체결 1건을 거래내역에 저장 (손익은 매도 시점에만 계산 → pnlKrw/roiPct null)
      recordPaperHistory({
        ts: Date.now(), market: us ? 'us' : 'kr',
        exchangeLabel: paperExchangeLabelFor(code, us, h && h.market),
        code: code, name: nm, side: 'buy', qty: n,
        priceKrw: priceKrw, priceLocal: price,
        avgBuyKrw: null, avgBuyLocal: null,
        totalKrw: amtKrw, totalLocal: amtLocal,
        feeKrw: fee.feeKrw, taxKrw: 0, feeLocal: fee.feeLocal, taxLocal: 0,
        reserved: !!ctx.reserved, orderKind: ctx.orderKind || null,
        pnlKrw: null, roiPct: null
      });
      renderPaper();
      updateTradeUI();
      setTradeMsg(nm + ' ' + fmtNum(n) + '주 매수 체결 (모의) · ' + fmtNum(Math.round(amtKrw)) + '원' +
        (us ? ' (' + fmtUsd(amtLocal) + ')' : '') + ' · 단가 ' + priceLabel +
        (fee.enabled ? ' · 수수료 ' + fmtPaperFeeShort(us, 'buy', fee) : ''), 'ok');
      refreshPaperQuotes();
      notifyTradeComplete('buy', nm, n, amtKrw, us, amtLocal);   // v1.5.8: 실제 매수 체결 성공 시에만 알림 + 목소리
      return true;
    } else {
      if (!h || h.qty < n) {
        setTradeMsg('매도할 수량이 부족해요 (보유 ' + (h ? fmtNum(h.qty) : 0) + '주)', 'err');
        return false;
      }
      // 매도 직전 평균 매수 단가·실현 손익·손익률 (거래내역 표시용)
      var avgBuyLocal = h.avg;
      var avgBuyKrw = us ? avgBuyLocal * rate : avgBuyLocal;
      var netKrw = amtKrw - fee.totalKrw;                       // 매도 수수료·거래세를 뺀 실수령액
      var pnlKrw = (priceKrw - avgBuyKrw) * n - fee.totalKrw;  // 실현손익에도 매도 수수료·세금 반영
      var costKrw = avgBuyKrw * n;
      var roiPct = costKrw > 0 ? pnlKrw / costKrw * 100 : null;
      var marketStr = h.market || '';
      paper.cash += netKrw;
      h.qty -= n;
      if (h.qty <= 0) paper.holdings = paper.holdings.filter(function (x) { return x.code !== code; });
      savePaper();
      if (q) paperQuotes[code] = q;
      // 📜 v1.5.9: 매도 체결 1건을 거래내역에 저장 — 매수 평균가 · 매도가 · 실현 손익 · 손익률
      recordPaperHistory({
        ts: Date.now(), market: us ? 'us' : 'kr',
        exchangeLabel: paperExchangeLabelFor(code, us, marketStr),
        code: code, name: nm, side: 'sell', qty: n,
        priceKrw: priceKrw, priceLocal: price,
        avgBuyKrw: avgBuyKrw, avgBuyLocal: avgBuyLocal,
        totalKrw: amtKrw, totalLocal: amtLocal,
        feeKrw: fee.feeKrw, taxKrw: fee.taxKrw, feeLocal: fee.feeLocal, taxLocal: fee.taxLocal,
        reserved: !!ctx.reserved, orderKind: ctx.orderKind || null,
        pnlKrw: pnlKrw, realizedPnl: pnlKrw, roiPct: roiPct
      });
      renderPaper();
      updateTradeUI();
      setTradeMsg(nm + ' ' + fmtNum(n) + '주 매도 체결 (모의) · ' + fmtNum(Math.round(amtKrw)) + '원' +
        (us ? ' (' + fmtUsd(amtLocal) + ')' : '') + ' · 단가 ' + priceLabel +
        (fee.enabled ? ' · 수수료·세금 ' + fmtPaperFeeShort(us, 'sell', fee) : ''), 'ok');
      notifyTradeComplete('sell', nm, n, amtKrw, us, amtLocal);   // v1.5.8: 실제 매도 체결 성공 시에만 알림 + 목소리
      return true;
    }
  }

  /* ---------- 모의투자 체결·충전 알림 (#orderConfirmModal, v1.5.8) ----------
   * NativeBridge.notifyTrade(side, title, body) → 안드로이드 상단 알림 + 목소리 안내
   *   side 'buy'    → trade_buy.mp3    · "매수 주문이 체결되었습니다"
   *   side 'sell'   → trade_sell.mp3   · "매도 주문이 체결되었습니다"
   *   side 'charge' → trade_charge.mp3 · "충전이 완료되었습니다"
   * 브라우저 미리보기처럼 브리지가 없는 환경에서는 에러 없이 조용히 건너뜁니다. */
  function notifyTradeNative(side, title, body) {
    try {
      if (typeof window === 'undefined' || !window.NativeBridge ||
          typeof window.NativeBridge.notifyTrade !== 'function') return;
      window.NativeBridge.notifyTrade(side, title, body);
    } catch (e) {}
  }

  function notifyTradeComplete(side, nm, n, amtKrw, us, amtLocal) {
    return notifyPaperTrade(side, nm, n, amtKrw, us, amtLocal);
  }

  // v1.8.0: 체결 알림(상단 알림 + 목소리) — 즉시 체결·예약 주문 체결 모두 이 함수를 쓴다.
  function notifyPaperTrade(side, nm, n, amtKrw, us, amtLocal) {
    var buy = side === 'buy';
    var title = buy ? '매수 주문이 체결되었습니다' : '매도 주문이 체결되었습니다';
    var body = nm + ' ' + fmtNum(n) + '주 · ' + fmtNum(Math.round(amtKrw)) + '원' +
      (us ? ' (' + fmtUsd(amtLocal) + ')' : '');
    notifyTradeNative(side, title, body);
    return { side: side, title: title, body: body };
  }

  function notifyChargeComplete(added) {
    if (!(added > 0)) return;   // 0원 충전은 알리지 않음
    notifyTradeNative('charge', '개미굴 · 충전 완료', '충전이 완료되었습니다 · +' + fmtNum(Math.round(added)) + '원');
  }

  /* ---------- ⏳ v1.8.0: 예약 주문 (미체결 지정가 · 자동 익절/손절) ----------
   *  - 주문 방식: 즉시 체결 | 예약 주문 (orderMode)
   *  - 매수: 지정가 이하로 현재가가 내려오면 자동 체결 (등록 시 현금 확인)
   *  - 매도: 목표가 이상 익절(takeProfit) 또는 지정가 이하 손절(stopLoss) 조건으로 자동 체결 (등록 시 보유 수량 확인)
   *  - 저장: localStorage(stockchart.paper_orders.v1) · 미체결 목록은 #paperTab · #secTrade 아래에 표시 + 취소 버튼
   *  - 시세 갱신(refreshQuotes / refreshPaperQuotes) 때 checkPendingOrders 가 조건을 검사해 즉시 체결한다. */
  function normalizePendingOrder(o) {
    if (!o || !o.code) return null;
    var side = o.side === 'sell' ? 'sell' : 'buy';
    var kind = side === 'buy' ? 'limit' : (o.kind === 'stopLoss' ? 'stopLoss' : 'takeProfit');
    var price = Number(o.price), qty = Math.round(Number(o.qty));
    if (!isFinite(price) || price <= 0 || !isFinite(qty) || qty <= 0) return null;
    return {
      id: String(o.id || ('po-' + Date.now() + '-' + Math.floor(Math.random() * 1000))),
      side: side, kind: kind,
      code: String(o.code).toUpperCase(),
      name: String(o.name || o.code),
      market: o.market === 'US' ? 'US' : 'KR',
      price: price, qty: qty,
      amtKrw: (o.amtKrw != null && isFinite(Number(o.amtKrw))) ? Number(o.amtKrw) : price * qty,
      createdAt: isFinite(Number(o.createdAt)) ? Number(o.createdAt) : Date.now()
    };
  }

  function loadPendingOrders() {
    var arr = [];
    try {
      var raw = storage.get(PAPER_ORDERS_KEY);
      if (raw) arr = JSON.parse(raw);
    } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    pendingOrders = arr.map(normalizePendingOrder).filter(function (x) { return !!x; });
    return pendingOrders;
  }

  function savePendingOrders() {
    storage.set(PAPER_ORDERS_KEY, JSON.stringify(pendingOrders));
    scheduleCloudSave();          // 🔐 v2.0.5: 예약 주문 변경 → 클라우드 자동 저장
  }

  function fmtOrderPrice(price, market) {
    return market === 'US' ? fmtUsd(price) : fmtNum(price) + '원';
  }

  function pendingOrderConditionText(o) {
    if (o.side === 'buy') return '지정가 ' + fmtOrderPrice(o.price, o.market) + ' 이하로 내려오면 자동 매수';
    if (o.kind === 'stopLoss') return '지정가 ' + fmtOrderPrice(o.price, o.market) + ' 이하로 내려가면 자동 매도 (손절)';
    return '목표가 ' + fmtOrderPrice(o.price, o.market) + ' 이상으로 오르면 자동 매도 (익절)';
  }

  function pendingOrderConditionMet(o, price) {
    if (price == null || !isFinite(price)) return false;
    if (o.side === 'buy') return price <= o.price;          // 지정가 이하 → 매수
    if (o.kind === 'stopLoss') return price <= o.price;     // 지정가 이하 → 손절 매도
    return price >= o.price;                                // 목표가 이상 → 익절 매도
  }

  function pendingOrderRowHtml(o) {
    var buy = o.side === 'buy';
    var badge = buy ? '예약 매수' : (o.kind === 'stopLoss' ? '예약 손절' : '예약 익절');
    return '<div class="pending-order-row" data-order-row="' + esc(o.id) + '">' +
      '<div class="po-main">' +
        '<div class="po-name">' + stockLinkHtml(o.code, o.name, o.market) +
          '<span class="po-side ' + (buy ? 'buy' : 'sell') + '">' + badge + '</span>' +
        '</div>' +
        '<div class="po-cond">' + fmtNum(o.qty) + '주 · ' + esc(pendingOrderConditionText(o)) + '</div>' +
      '</div>' +
      '<div class="po-actions">' +
        '<button type="button" class="po-edit" data-edit-order="' + esc(o.id) + '" aria-label="예약 주문 수정">✏️ 수정</button>' +
        '<button type="button" class="po-cancel" data-cancel-order="' + esc(o.id) + '" aria-label="예약 주문 취소">취소</button>' +
      '</div>' +
    '</div>';
  }

  function pendingOrdersForCode(code) {
    code = String(code || '').toUpperCase();
    return pendingOrders.filter(function (o) { return o.code === code; });
  }

  function renderPendingOrders() {
    var paperList = document.getElementById('paperPendingOrdersList');
    var countEl = document.getElementById('paperPendingCount');
    if (countEl) countEl.textContent = pendingOrders.length + '건';
    if (paperList) {
      if (!pendingOrders.length) {
        paperList.innerHTML = '<div class="po-empty">아직 미체결 예약 주문이 없어요. 종목 상세에서 `예약 주문`으로 지정가·익절/손절 주문을 걸어 보세요.</div>';
      } else {
        paperList.innerHTML = pendingOrders.map(pendingOrderRowHtml).join('');
      }
    }
    var tradeList = document.getElementById('tradePendingOrders');
    if (tradeList) {
      var mine = currentCode ? pendingOrdersForCode(currentCode) : [];
      if (!mine.length) {
        tradeList.innerHTML = '';
      } else {
        tradeList.innerHTML = '<div class="pending-title">이 종목 예약 주문 (' + mine.length + '건)</div>' + mine.map(pendingOrderRowHtml).join('');
      }
    }
  }

  function reservedBuyCashKrw(exceptId) {
    var sum = 0;
    pendingOrders.forEach(function (o) {
      if (o.side === 'buy' && o.id !== exceptId) sum += (Number(o.amtKrw) || 0) + reservedBuyOrderFeeKrw(o);
    });
    return sum;
  }

  function reservedSellQty(code, exceptId) {
    code = String(code || '').toUpperCase();
    var sum = 0;
    pendingOrders.forEach(function (o) {
      if (o.side === 'sell' && o.code === code && o.id !== exceptId) sum += o.qty;
    });
    return sum;
  }

  function registerPendingOrder(ctx) {
    var order = normalizePendingOrder({
      id: 'po-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      side: ctx.side, kind: ctx.side === 'buy' ? 'limit' : (ctx.reserveKind || 'takeProfit'),
      code: ctx.code, name: ctx.nm, market: ctx.us ? 'US' : 'KR',
      price: ctx.price, qty: ctx.n, amtKrw: ctx.amtKrw, createdAt: Date.now()
    });
    if (!order) return null;
    pendingOrders.push(order);
    savePendingOrders();
    renderPendingOrders();
    updateTradeUI();
    refreshPaperQuotes();   // 예약 종목 시세를 바로 확인·조건 검사
    setTradeMsg('예약 주문을 등록했어요 · ' + ctx.nm + ' ' + fmtNum(order.qty) + '주 · ' + pendingOrderConditionText(order), 'ok');
    showTopAlertBanner('⏳ 예약 주문 등록 · ' + ctx.nm + ' ' + fmtNum(order.qty) + '주 · ' + pendingOrderConditionText(order));
    return order;
  }

  function cancelPendingOrder(id) {
    var idx = -1;
    for (var i = 0; i < pendingOrders.length; i++) {
      if (pendingOrders[i].id === String(id)) { idx = i; break; }
    }
    if (idx < 0) return false;
    var o = pendingOrders[idx];
    pendingOrders.splice(idx, 1);
    savePendingOrders();
    renderPendingOrders();
    updateTradeUI();
    showTopAlertBanner('예약 주문을 취소했어요 · ' + o.name + ' ' + fmtNum(o.qty) + '주');
    return true;
  }

  /* ============================================================
   * ✏️ v2.1.5: 예약 주문 수정 (주문금액·수량)
   *  - 예약 주문 목록(`#paperPendingOrdersList` · `#tradePendingOrders`)의 `✏️ 수정` 버튼 → #orderEditModal
   *  - 단가/목표가(price) · 수량(qty) 을 수정하면 주문금액(amtKrw) = price × qty × rate 로 다시 계산
   *  - 검증: 수량 > 0 정수 · 단가/목표가 > 0 · 매수는 (주문금액+수수료) ≤ 사용 가능 현금(다른 대기 매수 예약 제외)
   *          · 매도는 수정 수량 ≤ 보유 수량 − 다른 대기 매도 예약 수량
   *  - 저장: savePendingOrders()(localStorage + 클라우드 자동 저장) → 목록 즉시 갱신
   * ============================================================ */
  var orderEditState = { open: false, id: null, error: '', priceInput: '', qtyInput: '' };

  function findPendingOrder(id) {
    var sid = String(id == null ? '' : id);
    for (var i = 0; i < pendingOrders.length; i++) {
      if (String(pendingOrders[i].id) === sid) return pendingOrders[i];
    }
    return null;
  }
  function isOrderEditOpen() { return !!orderEditState.open; }
  function orderEditRate(o) {
    if (!o || o.market !== 'US') return 1;
    var r = Number(fxCache.rate) || 0;
    if (r > 0) return r;
    var oldLocal = (Number(o.price) || 0) * (Number(o.qty) || 0);
    var oldKrw = Number(o.amtKrw) || 0;
    if (oldLocal > 0 && oldKrw > 0) return oldKrw / oldLocal;
    return 1;
  }
  function orderEditNormalizePrice(o, rawPrice) {
    var v = Number(String(rawPrice == null ? '' : rawPrice).replace(/,/g, '').trim());
    if (!isFinite(v) || v <= 0) return null;
    if (o && o.market === 'US') return Math.round(v * 100) / 100;
    return Math.round(v);
  }
  function orderEditNormalizeQty(rawQty) {
    var s = String(rawQty == null ? '' : rawQty).replace(/,/g, '').trim();
    if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return null;
    var v = Number(s);
    if (!isFinite(v) || v <= 0) return null;
    if (Math.floor(v) !== v) return null;   // 정수만
    return v;
  }
  /* 예약 주문 수정 값 검증 → { ok, error, price, qty, amtKrw, amtLocal, feeKrw, needKrw, availCash, freeQty } */
  function validatePendingOrderEdit(o, rawPrice, rawQty) {
    if (!o) return { ok: false, error: '예약 주문을 찾을 수 없어요.' };
    var price = orderEditNormalizePrice(o, rawPrice);
    if (price == null) return { ok: false, error: '단가(목표가)를 0보다 큰 값으로 입력해 주세요.' };
    var qty = orderEditNormalizeQty(rawQty);
    if (qty == null) return { ok: false, error: '수량은 1주 이상의 정수로 입력해 주세요.' };
    var us = o.market === 'US';
    var rate = orderEditRate(o);
    var amtLocal = price * qty;
    var amtKrw = amtLocal * rate;
    if (!isFinite(amtKrw) || amtKrw <= 0) return { ok: false, error: '주문금액이 올바르지 않아요.' };
    if (o.side === 'buy') {
      var fee = calcPaperFee(us, 'buy', amtLocal, amtKrw, rate);
      var needKrw = amtKrw + fee.totalKrw;
      var availCash = Math.max(0, (Number(paper.cash) || 0) - reservedBuyCashKrw(o.id));
      if (needKrw > availCash + 0.5) {
        return { ok: false, error: '현금이 부족해요 (필요 ' + fmtNum(Math.round(needKrw)) + '원, 예약 주문 제외 사용 가능 ' + fmtNum(Math.round(availCash)) + '원)', price: price, qty: qty, amtKrw: amtKrw, amtLocal: amtLocal, feeKrw: fee.totalKrw, needKrw: needKrw, availCash: availCash };
      }
      return { ok: true, error: '', price: price, qty: qty, amtKrw: amtKrw, amtLocal: amtLocal, feeKrw: fee.totalKrw, needKrw: needKrw, availCash: availCash };
    }
    var h = findHolding(o.code);
    var heldQty = h ? (Number(h.qty) || 0) : 0;
    var freeQty = Math.max(0, heldQty - reservedSellQty(o.code, o.id));
    if (qty > freeQty) {
      return { ok: false, error: '매도할 수량이 부족해요 (보유 ' + fmtNum(heldQty) + '주, 기존 예약 매도 ' + fmtNum(reservedSellQty(o.code, o.id)) + '주)', price: price, qty: qty, amtKrw: amtKrw, amtLocal: amtLocal, heldQty: heldQty, freeQty: freeQty };
    }
    return { ok: true, error: '', price: price, qty: qty, amtKrw: amtKrw, amtLocal: amtLocal, feeKrw: 0, needKrw: 0, heldQty: heldQty, freeQty: freeQty };
  }
  /* 예약 주문 실제 수정 적용(검증 → 값 갱신 → 저장 · 목록 갱신) */
  function updatePendingOrder(id, rawPrice, rawQty) {
    var o = findPendingOrder(id);
    if (!o) return { ok: false, error: '예약 주문을 찾을 수 없어요.' };
    var v = validatePendingOrderEdit(o, rawPrice, rawQty);
    if (!v.ok) return v;
    o.price = v.price;
    o.qty = v.qty;
    o.amtKrw = v.amtKrw;
    savePendingOrders();
    renderPendingOrders();
    updateTradeUI();
    return { ok: true, error: '', order: o };
  }
  function orderEditBodyHtml() {
    var o = findPendingOrder(orderEditState.id);
    if (!o) return '<div class="board-state"><div class="board-state-title">예약 주문을 찾을 수 없어요</div></div>';
    var us = o.market === 'US';
    var buy = o.side === 'buy';
    var badge = buy ? '예약 매수' : (o.kind === 'stopLoss' ? '예약 손절' : '예약 익절');
    var priceLabel = buy ? '지정가 (주문 단가)' : (o.kind === 'stopLoss' ? '지정가 (손절가)' : '목표가 (익절가)');
    var priceInp = (orderEditState.priceInput !== '' && orderEditState.priceInput != null) ? orderEditState.priceInput : String(o.price);
    var qtyInp = (orderEditState.qtyInput !== '' && orderEditState.qtyInput != null) ? orderEditState.qtyInput : String(o.qty);
    var lim = buy
      ? ('주문 가능 현금 ' + fmtNum(Math.round(Math.max(0, (Number(paper.cash) || 0) - reservedBuyCashKrw(o.id)))) + '원')
      : ('매도 가능 수량 ' + fmtNum(Math.max(0, (findHolding(o.code) ? Number(findHolding(o.code).qty) || 0 : 0) - reservedSellQty(o.code, o.id))) + '주');
    return '<div class="order-edit-stock">' +
        stockLinkHtml(o.code, o.name, o.market, 'order-edit-name') +
        '<span class="po-side ' + (buy ? 'buy' : 'sell') + '">' + badge + '</span>' +
        '<span class="pdm-badge' + (us ? ' us' : '') + '">' + (us ? '미국' : '국내') + '</span>' +
      '</div>' +
      '<div class="order-edit-cond">' + esc(pendingOrderConditionText(o)) + '</div>' +
      '<label class="board-write-label" for="orderEditPrice">' + esc(priceLabel) + (us ? ' (USD)' : ' (원)') + '</label>' +
      '<input id="orderEditPrice" class="board-input" type="text" inputmode="decimal" placeholder="' + (us ? '예: 185.50' : '예: 65000') + '" value="' + esc(priceInp) + '">' +
      '<label class="board-write-label" for="orderEditQty">수량 (주)</label>' +
      '<input id="orderEditQty" class="board-input" type="text" inputmode="numeric" placeholder="1주 이상 정수" value="' + esc(qtyInp) + '">' +
      '<div class="order-edit-amount" id="orderEditAmount">주문금액 ' + esc(orderEditAmountText(o)) + '</div>' +
      '<div class="order-edit-limit" id="orderEditLimit">' + esc(lim) + '</div>' +
      '<div class="board-msg' + (orderEditState.error ? ' err' : '') + '" id="orderEditMsg">' + esc(orderEditState.error || '') + '</div>' +
      '<div class="board-write-actions">' +
        '<button type="button" class="board-submit" id="btnOrderEditSave">저장</button>' +
        '<button type="button" class="board-mini-btn cancel" id="btnOrderEditCancel">취소</button>' +
      '</div>';
  }
  function orderEditAmountText(o) {
    if (!o) return '';
    var us = o.market === 'US';
    var price = orderEditNormalizePrice(o, orderEditState.priceInput !== '' && orderEditState.priceInput != null ? orderEditState.priceInput : o.price);
    var qty = orderEditNormalizeQty(orderEditState.qtyInput !== '' && orderEditState.qtyInput != null ? orderEditState.qtyInput : o.qty);
    if (price == null || qty == null) return '단가·수량을 확인해 주세요';
    var rate = orderEditRate(o);
    var amtLocal = price * qty;
    var amtKrw = amtLocal * rate;
    if (us) return fmtUsd(amtLocal) + ' (≈ ' + fmtNum(Math.round(amtKrw)) + '원 · 수량 ' + fmtNum(qty) + '주)';
    return fmtNum(Math.round(amtKrw)) + '원 (수량 ' + fmtNum(qty) + '주)';
  }
  function renderOrderEditModal() {
    var body = document.getElementById('orderEditBody');
    if (body) body.innerHTML = orderEditBodyHtml();
    return true;
  }
  function updateOrderEditPreview() {
    var o = findPendingOrder(orderEditState.id);
    if (!o) return false;
    var pEl = document.getElementById('orderEditPrice');
    var qEl = document.getElementById('orderEditQty');
    if (pEl) orderEditState.priceInput = String(pEl.value == null ? '' : pEl.value);
    if (qEl) orderEditState.qtyInput = String(qEl.value == null ? '' : qEl.value);
    var amtEl = document.getElementById('orderEditAmount');
    if (amtEl) amtEl.textContent = '주문금액 ' + orderEditAmountText(o);
    return true;
  }
  function openPendingOrderEdit(id) {
    var o = findPendingOrder(id);
    if (!o) { try { cardToastFallback('예약 주문을 찾을 수 없어요.'); } catch (e) {} return false; }
    orderEditState.open = true;
    orderEditState.id = String(o.id);
    orderEditState.error = '';
    orderEditState.priceInput = String(o.price);
    orderEditState.qtyInput = String(o.qty);
    renderOrderEditModal();
    var modal = document.getElementById('orderEditModal');
    if (modal) modal.classList.remove('hidden');
    return true;
  }
  function cardToastFallback(msg) { try { toast(msg); } catch (e) {} }
  function closePendingOrderEdit() {
    orderEditState.open = false;
    orderEditState.id = null;
    orderEditState.error = '';
    var modal = document.getElementById('orderEditModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }
  function submitPendingOrderEdit() {
    var o = findPendingOrder(orderEditState.id);
    if (!o) {
      orderEditState.error = '예약 주문을 찾을 수 없어요.';
      var em = document.getElementById('orderEditMsg');
      if (em) { em.textContent = orderEditState.error; em.className = 'board-msg err'; }
      return { ok: false, error: orderEditState.error };
    }
    var pEl = document.getElementById('orderEditPrice');
    var qEl = document.getElementById('orderEditQty');
    var rawPrice = pEl ? pEl.value : orderEditState.priceInput;
    var rawQty = qEl ? qEl.value : orderEditState.qtyInput;
    orderEditState.priceInput = String(rawPrice == null ? '' : rawPrice);
    orderEditState.qtyInput = String(rawQty == null ? '' : rawQty);
    var res = updatePendingOrder(o.id, rawPrice, rawQty);
    if (!res.ok) {
      orderEditState.error = res.error || '예약 주문을 수정하지 못했어요.';
      var msgEl = document.getElementById('orderEditMsg');
      if (msgEl) { msgEl.textContent = orderEditState.error; msgEl.className = 'board-msg err'; }
      return res;
    }
    var updated = res.order;
    closePendingOrderEdit();
    showTopAlertBanner('✏️ 예약 주문 수정 · ' + updated.name + ' ' + fmtNum(updated.qty) + '주 · ' + pendingOrderConditionText(updated));
    cardToastFallback('✏️ 예약 주문을 수정했어요 · ' + updated.name + ' ' + fmtNum(updated.qty) + '주 · ' + pendingOrderConditionText(updated));
    return res;
  }

  // 예약 주문 1건을 실제 모의 체결
  // ⏱ v2.1.6: 체결 단가는 예약한 지정가/목표가(o.price)가 아니라 현재 시세(q.price) 기준
  //   (국내 반올림 · 미국 소수 둘째 자리). 시세가 없을 때만 o.price 로 폴백한다 → 유리한 가격 펌핑 방지.
  function executeReservedOrder(o, qArg) {
    var us = o.market === 'US';
    var rate = us ? (fxCache.rate || 0) : 1;
    if (us && !rate) return false;
    var q = qArg || quotes[o.code] || paperQuotes[o.code] || null;
    var execPrice = tradeExecPrice(q, us);
    if (execPrice == null) execPrice = normTradePrice(o.price, us);
    if (execPrice == null) return false;
    var amtLocal = execPrice * o.qty;
    var amtKrw = amtLocal * rate;
    var ctx = {
      side: o.side, code: o.code, nm: o.name, price: execPrice, n: o.qty, us: us, rate: rate,
      amtLocal: amtLocal, amtKrw: amtKrw, reserved: true, orderId: o.id, orderKind: o.kind
    };
    var ok = executePaperTrade(ctx);
    if (ok) {
      var what = o.side === 'buy' ? '매수' : (o.kind === 'stopLoss' ? '손절 매도' : '익절 매도');
      showTopAlertBanner('⏳ 예약 주문 체결 · ' + o.name + ' ' + fmtNum(o.qty) + '주 ' + what + ' · ' + fmtOrderPrice(execPrice, o.market));
    }
    return !!ok;
  }

  // 시세 갱신 때 미체결 예약 주문들의 체결 조건을 검사한다.
  function checkPendingOrders(quoteMap) {
    if (!pendingOrders.length) return [];
    var map = quoteMap || {};
    var filled = [];
    var remain = [];
    var changed = false;
    for (var i = 0; i < pendingOrders.length; i++) {
      var o = pendingOrders[i];
      var q = map[o.code] || paperQuotes[o.code] || quotes[o.code] || null;
      // ⏸ v2.0.8: 해당 시장이 휴장·장 마감(CLOSE)이면 조건에 닿아도 체결하지 않고 대기 유지 — 장중(OPEN)일 때만 체결
      if (!isPaperMarketTradable(q)) { remain.push(o); continue; }
      var price = (q && q.price != null) ? q.price : null;
      if (price != null && pendingOrderConditionMet(o, price)) {
        changed = true;
        if (executeReservedOrder(o, q)) filled.push(o);
        else showTopAlertBanner('⏳ 예약 주문 취소 · ' + o.name + ' (잔액 또는 보유 수량 부족)');
      } else {
        remain.push(o);
      }
    }
    if (changed) {
      pendingOrders = remain;
      savePendingOrders();
      renderPendingOrders();
      updateTradeUI();
      renderPaper();
    }
    return filled;
  }

  function setOrderMode(mode) {
    orderMode = mode === 'reserved' ? 'reserved' : 'instant';
    renderTradeModeUI();
    return orderMode;
  }

  function setSellReserveKind(kind) {
    sellReserveKind = kind === 'stopLoss' ? 'stopLoss' : 'takeProfit';
    renderTradeModeUI();
    return sellReserveKind;
  }

  function renderTradeModeUI() {
    var reserved = orderMode === 'reserved';
    var bi = document.getElementById('btnTradeModeInstant');
    var br = document.getElementById('btnTradeModeReserved');
    if (bi) { bi.classList.toggle('active', !reserved); bi.setAttribute('aria-pressed', !reserved ? 'true' : 'false'); }
    if (br) { br.classList.toggle('active', reserved); br.setAttribute('aria-pressed', reserved ? 'true' : 'false'); }
    var row = document.getElementById('reserveKindRow');
    if (row) row.classList.toggle('hidden', !reserved);
    var tp = document.getElementById('btnReserveTakeProfit');
    var sl = document.getElementById('btnReserveStopLoss');
    if (tp) { tp.classList.toggle('active', sellReserveKind !== 'stopLoss'); tp.setAttribute('aria-pressed', sellReserveKind !== 'stopLoss' ? 'true' : 'false'); }
    if (sl) { sl.classList.toggle('active', sellReserveKind === 'stopLoss'); sl.setAttribute('aria-pressed', sellReserveKind === 'stopLoss' ? 'true' : 'false'); }
    // ⏱ v2.1.6: 즉시 체결 모드에서는 주문 단가를 현재 시세로 고정(읽기 전용)한다.
    var priceEl = document.getElementById('paperPriceInput');
    if (priceEl) {
      priceEl.readOnly = !reserved;
      if (priceEl.classList) priceEl.classList.toggle('readonly', !reserved);
      if (priceEl.setAttribute) priceEl.setAttribute('aria-readonly', reserved ? 'false' : 'true');
      if (!reserved) {
        var qNow = currentCode ? quotes[currentCode] : null;
        if (qNow && qNow.price != null) priceEl.value = fmtTradePriceInput(qNow.price);
        tradePriceEdited = false;
      }
    }
    // 🏷️ v2.1.8: 주문 단가 라벨 문구 — 즉시 체결은 '(현재 시장가)', 예약 주문은 '(희망 매수·매도가)'
    var priceHint = document.getElementById('tradePriceHint');
    if (priceHint) priceHint.textContent = reserved ? '(희망 매수·매도가)' : '(현재 시장가)';
    if (priceEl && priceEl.setAttribute) priceEl.setAttribute('aria-label', reserved ? '주문 단가 (희망 매수가·매도가)' : '주문 단가 (현재 시장가)');
    var hint = document.getElementById('tradeModeHint');
    if (hint) {
      if (!reserved) hint.textContent = '현재 시장가로 지금 바로 모의 체결해요.';
      else if (sellReserveKind === 'stopLoss') hint.textContent = '예약 주문: 매수는 지정가 이하, 매도(손절)는 지정가 이하로 내려오면 자동 체결해요.';
      else hint.textContent = '예약 주문: 매수는 지정가 이하로 내려오면, 매도(익절)는 목표가 이상으로 오르면 자동 체결해요.';
    }
    renderPendingOrders();
  }

  /* ---------- 호가 ---------- */
  function parseOrderLevels(rows) {
    var out = [];
    (rows || []).forEach(function (x) {
      if (!x) return;
      var pr, vol;
      if (Array.isArray(x)) { pr = num(x[0]); vol = num(x[1]); }
      else {
        pr = num(x.price != null ? x.price : (x.orderPrice != null ? x.orderPrice : (x.askPrice != null ? x.askPrice : x.bidPrice)));
        vol = num(x.volume != null ? x.volume : (x.remainingQuantity != null ? x.remainingQuantity : (x.quantity != null ? x.quantity : x.qty)));
      }
      if (pr == null || pr <= 0) return;
      out.push({ price: pr, volume: vol == null ? 0 : vol });
    });
    return out.slice(0, 10);
  }

  function parseOrderbook(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    if (!j) return null;
    var ask = parseOrderLevels(j.askLevels);
    var bid = parseOrderLevels(j.bidLevels);
    if (!ask.length && !bid.length) return null;
    var sumAsk = 0, sumBid = 0;
    ask.forEach(function (x) { sumAsk += x.volume; });
    bid.forEach(function (x) { sumBid += x.volume; });
    return {
      ask: ask, bid: bid,
      basePrice: num(j.basePrice),
      totalAsk: num(j.totalAskVolume) != null ? num(j.totalAskVolume) : sumAsk,
      totalBid: num(j.totalBidVolume) != null ? num(j.totalBidVolume) : sumBid
    };
  }

  function renderOrderbook(d) {
    if (!d || (!(d.ask || []).length && !(d.bid || []).length)) return '';
    var all = (d.ask || []).concat(d.bid || []);
    var maxv = 1;
    all.forEach(function (x) { if (x.volume > maxv) maxv = x.volume; });
    function colHtml(title, arr, side) {
      var rows = (arr || []).map(function (x) {
        var w = maxv > 0 ? (x.volume / maxv * 100) : 0;
        return '<div class="ob-row ' + side + '"><div class="ob-bar" style="width:' + w.toFixed(1) + '%"></div>' +
          '<span class="ob-price">' + fmtNum(x.price) + '</span>' +
          '<span class="ob-vol">' + fmtNum(x.volume) + '</span></div>';
      }).join('');
      return '<div class="ob-col ' + side + '"><div class="ob-head"><span>' + title + ' (' + (arr || []).length + ')</span><span>잔량</span></div>' + rows + '</div>';
    }
    return '<div class="ob-cols">' + colHtml('매도호가', d.ask, 'ask') + colHtml('매수호가', d.bid, 'bid') + '</div>' +
      '<div class="ob-total"><span>매도 총잔량 <b>' + fmtNum(d.totalAsk) + '</b></span>' +
        '<span>매수 총잔량 <b>' + fmtNum(d.totalBid) + '</b></span></div>';
  }

  function loadOrderbook(code) {
    var seq = ++orderbookSeq;
    var body = document.getElementById('orderbookBody');
    if (!body || !code) return Promise.resolve(null);
    if (isUS()) {
      body.innerHTML = '<div class="orderbook-note">미국 주식은 호가 정보를 제공하지 않아요.</div>';
      return Promise.resolve(null);
    }
    if (!CODE_RE.test(String(code).toUpperCase())) {
      body.innerHTML = '<div class="orderbook-note">국내 종목만 호가를 볼 수 있어요.</div>';
      return Promise.resolve(null);
    }
    body.innerHTML = '<div class="muted pad">호가를 불러오는 중…</div>';
    var epoch = stateEpoch;
    var market = currentMarket;
    var url = 'https://stock.naver.com/api/stockSecurity/items/v2/domestic/' +
      encodeURIComponent(code) + '/order-book?depth=10';
    return nativeFetch(url).then(function (text) {
      if (seq !== orderbookSeq || epoch !== stateEpoch || market !== currentMarket || currentCode !== code) return null;
      var d = parseOrderbook(text);
      if (!d) { body.innerHTML = '<div class="orderbook-note">지금은 호가 정보가 없어요.</div>'; return null; }
      body.innerHTML = renderOrderbook(d);
      return d;
    }, function () {
      if (seq !== orderbookSeq || epoch !== stateEpoch || market !== currentMarket || currentCode !== code) return null;
      body.innerHTML = '<div class="orderbook-note">호가를 불러오지 못했어요.</div>';
      return null;
    });
  }

  /* v1.6.8: 3초 자동 갱신용 조용한 호가 갱신 — '불러오는 중…' 깜빡임 없이 성공 시에만 교체, 요청 중복 방지 */
  var orderbookQuietBusy = false;
  function refreshOrderbookQuiet(code) {
    if (orderbookQuietBusy || !code || isUS() || !CODE_RE.test(String(code).toUpperCase())) return null;
    orderbookQuietBusy = true;
    var epoch = stateEpoch;
    var market = currentMarket;
    var url = 'https://stock.naver.com/api/stockSecurity/items/v2/domestic/' +
      encodeURIComponent(code) + '/order-book?depth=10';
    return nativeFetch(url).then(function (text) {
      if (epoch !== stateEpoch || market !== currentMarket || currentCode !== code) return null;
      var d = parseOrderbook(text);
      if (!d) return null;
      var body = document.getElementById('orderbookBody');
      if (body) body.innerHTML = renderOrderbook(d);
      return d;
    }, function () { return null; }).then(function (d) {
      orderbookQuietBusy = false;
      return d;
    });
  }

  /* ---------- 관리종목 배지 (한국 종목 상세 전용) ---------- */
  function isManagedDetail(d) {
    if (!d) return false;
    if (String(d.isManagement || '').trim().toUpperCase() === 'Y') return true;
    var g = d.manageStatusGb == null ? '0' : String(d.manageStatusGb).trim();
    return g !== '' && g !== '0';
  }

  function renderManageBadge(isManaged) {
    var b = document.getElementById('dManage');
    if (!b) return;
    b.classList.toggle('hidden', !isManaged);
  }

  function loadManageStatus(code) {
    var seq = ++manageSeq;
    renderManageBadge(false);
    if (!code || isUS() || !CODE_RE.test(String(code).toUpperCase())) {
      renderDividendSection(code);   // 💰 v1.10.0: 미국 종목은 usBasicCache.dividend 를 그린다
      return Promise.resolve(false);
    }
    if (manageCache[code] != null) {
      renderManageBadge(!!manageCache[code]);
      renderDividendSection(code);   // 💰 v1.10.0: 캐시된 배당 정보 표시
      return Promise.resolve(!!manageCache[code]);
    }
    renderDividendSection(code);     // 로딩 문구 또는 캐시
    var epoch = stateEpoch;
    var market = currentMarket;
    var url = 'https://stock.naver.com/api/domestic/detail/' + encodeURIComponent(code) +
      '/detail?codeType=KRX';
    return nativeFetch(url).then(function (text) {
      if (seq !== manageSeq || epoch !== stateEpoch || market !== currentMarket || currentCode !== code) return null;
      var d = null;
      try { d = JSON.parse(text); } catch (e) { d = null; }
      var m = isManagedDetail(d);
      manageCache[code] = m;
      dividendCache[code] = parseKrDividend(d);   // 💰 v1.10.0: dividendRate · dividendAmount
      renderManageBadge(m);
      renderDividendSection(code);
      return m;
    }, function () {
      if (seq !== manageSeq || epoch !== stateEpoch || market !== currentMarket || currentCode !== code) return null;
      renderManageBadge(false);
      if (!dividendCache[code]) dividendCache[code] = { has: false };
      renderDividendSection(code);
      return false;
    });
  }

  /* ---------- v1.8.0: 오프닝 스플래시 — 금색 기하학 개미 아이콘만 작게 서서히 페이드인 ----------
   * 화면 중앙에 투명 누끼 금색 기하학 개미 심볼(ant-face.png — v1.8.0 새 아이콘에서 배경 제거)만 92px 로 배치하고
   * CSS 애니메이션(splash-symbol-fade 1.0s ease)으로 서서히 나타난 뒤 약 2.3초에 페이드아웃해 메인 화면으로 넘어간다.
   * (v1.8.0: `개미굴` 글자 애니메이션·#splashLetters 제거 · 윙크 모션 없음 · 영상 없음) */
  var splashTimer = null;
  var SPLASH_HOLD_MS = 2300;       // 약 2.3초에 스플래시 닫기 시작

  function clearSplashTimers() {
    if (splashTimer) { clearTimeout(splashTimer); splashTimer = null; }
  }

  function finishSplash(delay) {
    var sp = document.getElementById('splash');
    if (!sp) return;
    clearSplashTimers();
    function closeNow() {
      if (!sp || sp.classList.contains('hidden')) return;
      sp.classList.add('out');
      setTimeout(function () {
        sp.classList.add('hidden');
        notifyBgmReady();   // v1.6.8: 스플래시 종료 후 BGM 재생 보정
        scheduleAutoUpdateCheck();   // 🔄 v1.7.3: 스플래시 종료 후 약 1.5초 뒤 업데이트 자동 확인
        authGateAfterSplash();       // 🔐 v2.0.5: 스플래시 다음 로그인 화면(또는 자동 로그인 세션 복원)
      }, 420);
    }
    if (delay && delay > 0) {
      splashTimer = setTimeout(closeNow, delay);
    } else {
      closeNow();
    }
  }

  function startSplash() {
    var sp = document.getElementById('splash');
    if (!sp) { scheduleAutoUpdateCheck(); authGateAfterSplash(); return; }
    // 같은 세션에서 60초 안에 페이지가 다시 로드돼도 스플래시를 두 번 틀지 않는다.
    try {
      var ss = window.sessionStorage;
      if (ss) {
        var now = Date.now();
        var last = Number(ss.getItem('gm_splash_at') || 0);
        if (last && (now - last) < 60000) {
          sp.classList.add('hidden');
          scheduleAutoUpdateCheck();
          authGateAfterSplash();
          return;
        }
        ss.setItem('gm_splash_at', String(now));
      }
    } catch (e) {}
    sp.classList.remove('hidden', 'out');
    clearSplashTimers();
    // 약 2.3초 뒤 페이드아웃 시작 (페이드 0.42초 후 숨김) — 아이콘 페이드인은 CSS(splash-symbol-fade)가 담당
    splashTimer = setTimeout(function () {
      if (sp.classList.contains('hidden')) return;
      finishSplash(0);
    }, SPLASH_HOLD_MS);
  }

  function dismissSplash() {
    var sp = document.getElementById('splash');
    if (!sp) return;
    finishSplash(0);
  }

  /* ---------- 왼쪽 슬라이드 드로어 메뉴 (v1.5.2 · v1.6.0 🐜 도우미 버튼) ----------
   * 구성(순서): 🇰🇷 한국 주식 → 🇺🇸 미국 주식 → 💼 모의투자 → 🌙 다크모드 → 🔔 알림 설정
   * 맨 아래 왼쪽: 🐜 개미굴 도우미 버튼(#btnDrawerHelper)
   */
  function isDrawerOpen() {
    return !!drawerOpen;
  }

  function renderDrawerMarket() {
    var kr = document.getElementById('btnDrawerKR');
    var us = document.getElementById('btnDrawerUS');
    if (kr) {
      kr.classList.toggle('active', currentMarket === 'KR');
      kr.setAttribute('aria-current', currentMarket === 'KR' ? 'true' : 'false');
    }
    if (us) {
      us.classList.toggle('active', currentMarket === 'US');
      us.setAttribute('aria-current', currentMarket === 'US' ? 'true' : 'false');
    }
  }

  /* ---------- 🌙 다크모드 / 화이트(라이트) 테마 (v1.5.4) ---------- */
  function isLightTheme() { return colorTheme === 'light'; }

  function renderDrawerTheme() {
    var btn = document.getElementById('btnDrawerTheme');
    var badge = document.getElementById('drawerThemeBadge');
    var sum = document.getElementById('drawerThemeSummary');
    var dark = !isLightTheme();
    if (btn) btn.setAttribute('aria-checked', dark ? 'true' : 'false');
    if (badge) {
      badge.textContent = dark ? 'ON' : 'OFF';
      badge.classList.toggle('on', dark);
      badge.classList.toggle('off', !dark);
    }
    if (sum) sum.textContent = dark ? '어두운 화면 · 끄면 화이트 모드' : '밝은 화면 · 켜면 다크 모드';
  }

  function applyColorTheme(theme, persist) {
    colorTheme = theme === 'light' ? 'light' : 'dark';
    var light = colorTheme === 'light';
    try {
      if (document.documentElement && document.documentElement.classList) document.documentElement.classList.toggle('light', light);
    } catch (e) {}
    try {
      if (document.body && document.body.classList) document.body.classList.toggle('light', light);
    } catch (e) {}
    if (persist) storage.set(THEME_KEY, colorTheme);
    renderDrawerTheme();
    if (chartState && isDetailActive()) drawChart();   // 캔버스 차트도 테마 색으로 다시 그린다
  }

  function toggleColorTheme() {
    applyColorTheme(colorTheme === 'light' ? 'dark' : 'light', true);
  }

  /* ---------- 🎵 배경음악 ON/OFF (v1.6.0 — 상단바 빠른 버튼 #btnTopBgm · NativeBridge.setBgmEnabled) ----------
   * 설정값은 localStorage(stockchart.bgm.v1, 'on'|'off')에 저장하고 (기본 ON),
   * NativeBridge.setBgmEnabled(enabled) 로 네이티브에 전달해 bgm_ant.mp3 루프 재생을 즉시 켜고 끈다.
   * (드로어 스위치 없이 상단바 제목 옆 🎵 ON/OFF 버튼 단독으로 조작한다) */
  function normalizeBgmEnabled(v) {
    if (v === false || v === 0) return false;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'off' || s === '0' || s === 'false' || s === 'no') return false;
    if (s === 'on' || s === '1' || s === 'true' || s === 'yes') return true;
    return true;   // 저장값 없음 → 기본 ON
  }

  function loadBgmEnabled() {
    var saved = null;
    try { saved = storage.get(BGM_KEY); } catch (e) { saved = null; }
    if ((saved === null || typeof saved === 'undefined' || saved === '') &&
        window.NativeBridge && typeof window.NativeBridge.isBgmEnabled === 'function') {
      try { saved = window.NativeBridge.isBgmEnabled(); } catch (e) {}
    }
    bgmEnabled = normalizeBgmEnabled(saved);
  }

  function syncBgmNative() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.setBgmEnabled === 'function') {
        window.NativeBridge.setBgmEnabled(!!bgmEnabled);
      }
      if (bgmEnabled && window.NativeBridge && typeof window.NativeBridge.ensureBgmPlaying === 'function') {
        window.NativeBridge.ensureBgmPlaying();   // v1.6.8: 페이지 로드 직후 BGM 재생 보정
      }
    } catch (e) {}
  }

  /* 🎵 v1.6.8: 스플래시 종료 · 앱 복귀 시 네이티브 BGM 재생을 한 번 더 보정한다 (일시 오류·포커스로 멈춘 경우 재시도) */
  function notifyBgmReady() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.ensureBgmPlaying === 'function') {
        window.NativeBridge.ensureBgmPlaying();
      }
    } catch (e) {}
  }

  function setBgmEnabled(enabled, opts) {
    bgmEnabled = !!enabled;
    try { storage.set(BGM_KEY, bgmEnabled ? 'on' : 'off'); } catch (e) {}
    syncBgmNative();
    renderBgmUi();
    if (!opts || !opts.silent) {
      toast(bgmEnabled ? '배경음악을 켰어요. 🎵' : '배경음악을 껐어요.');
    }
    return bgmEnabled;
  }

  function toggleBgm() {
    return setBgmEnabled(!bgmEnabled);
  }

  /* ---------- 🎶 v2.0.7: 6곡 BGM 릴레이 · 상단 통합 알약 [ 🎶 1/6 | ON ] · 곡 선택 모달 (#bgmPickerModal) ----------
   * - 상단 통합 알약: 왼쪽 #btnBgmPicker → #bgmPickerModal(6곡 목록 · 🔁 6곡 자동 릴레이 · ⏭ 다음 곡) · 오른쪽 #btnTopBgm → ON/OFF 토글
   * - 저장: localStorage stockchart.bgm_track.v1(0~5) / stockchart.bgm_relay.v1('on'|'off') + NativeBridge(SharedPreferences)
   * - 곡을 누르면 즉시 그 곡으로 전환 재생(꺼져 있었으면 자동으로 켜고 재생) · 네이티브는 window.__onBgmTrackChanged(idx, relay) 로 동기화 */
  function normalizeBgmTrackIndex(v) {
    var n = Number(v);
    if (!isFinite(n)) return 0;
    n = Math.floor(n);
    var len = BGM_TRACKS.length;
    if (len <= 0) return 0;
    n = n % len;
    if (n < 0) n += len;
    return n;
  }

  function normalizeBgmRelay(v) {
    if (v === false || v === 0) return false;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'off' || s === '0' || s === 'false' || s === 'no') return false;
    return true;   // 저장값 없음 → 기본 ON (6곡 자동 릴레이)
  }

  function bgmTrackInfo(index) {
    return BGM_TRACKS[normalizeBgmTrackIndex(index)] || BGM_TRACKS[0];
  }

  function bgmTrackLabel(index) {
    var t = bgmTrackInfo(index);
    return t ? t.name : '';
  }

  function readNativeBgmState() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.getBgmState === 'function') {
        var raw = window.NativeBridge.getBgmState();
        if (raw && typeof raw === 'object') return raw;
        if (typeof raw === 'string' && raw) return JSON.parse(raw);
      }
    } catch (e) {}
    return null;
  }

  function loadBgmTrackState() {
    var savedTrack = null, savedRelay = null;
    try { savedTrack = storage.get(BGM_TRACK_KEY); } catch (e) { savedTrack = null; }
    try { savedRelay = storage.get(BGM_RELAY_KEY); } catch (e) { savedRelay = null; }
    bgmTrackIndex = normalizeBgmTrackIndex(savedTrack == null || savedTrack === '' ? 0 : savedTrack);
    bgmRelay = normalizeBgmRelay(savedRelay);
    var native = readNativeBgmState();
    if (native) {
      if (typeof native.track === 'number') bgmTrackIndex = normalizeBgmTrackIndex(native.track);
      else if (typeof native.index === 'number') bgmTrackIndex = normalizeBgmTrackIndex(native.index);
      if (typeof native.relay === 'boolean') bgmRelay = native.relay;
    }
    return bgmTrackIndex;
  }

  function renderBgmUi() {
    // v1.6.0: 상단바 빠른 버튼(#btnTopBgm) — 🎵 ON / OFF
    var top = document.getElementById('btnTopBgm');
    var topTxt = document.getElementById('btnTopBgmText');
    if (top) {
      top.setAttribute('aria-checked', bgmEnabled ? 'true' : 'false');
      top.classList.toggle('on', bgmEnabled);
      top.classList.toggle('off', !bgmEnabled);
    }
    if (topTxt) topTxt.textContent = bgmEnabled ? 'ON' : 'OFF';
    // v2.0.7: 통합 알약 왼쪽 🎶 1/6 — 현재 곡 번호 표시 + aria-label
    var num = document.getElementById('btnBgmTrackNum');
    if (num) num.textContent = (bgmTrackIndex + 1) + '/' + BGM_TRACKS.length;
    var pick = document.getElementById('btnBgmPicker');
    if (pick) {
      pick.setAttribute('aria-label', '배경음악 곡 선택 (현재 ' + (bgmTrackIndex + 1) + '/' + BGM_TRACKS.length + ' · ' + bgmTrackLabel(bgmTrackIndex) + ')');
      pick.setAttribute('title', '배경음악 곡 선택 · ' + bgmTrackLabel(bgmTrackIndex));
    }
    var pill = document.getElementById('bgmPillGroup');
    if (pill) pill.classList.toggle('off', !bgmEnabled);
    renderBgmPicker();
  }

  function bgmTrackItemHtml(t, current) {
    var c = current ? ' current' : '';
    return '<button type="button" class="bgm-track-item' + c + '" data-bgm-track="' + t.index + '"' +
      (current ? ' aria-current="true"' : '') + '>' +
      '<span class="bgm-track-num">' + (t.index + 1) + '</span>' +
      '<span class="bgm-track-main">' +
        '<span class="bgm-track-name">' + t.name + '</span>' +
        '<span class="bgm-track-tags">' +
          '<span class="bgm-genre ' + t.cls + '">' + t.genre + '</span>' +
          '<span class="bgm-track-state">▶ 재생 중</span>' +
        '</span>' +
      '</span>' +
    '</button>';
  }

  function renderBgmPicker() {
    var list = document.getElementById('bgmTrackList');
    if (list) {
      var html = '';
      for (var i = 0; i < BGM_TRACKS.length; i++) {
        html += bgmTrackItemHtml(BGM_TRACKS[i], i === bgmTrackIndex);
      }
      list.innerHTML = html;
    }
    var sw = document.getElementById('btnBgmRelay');
    var swTxt = document.getElementById('btnBgmRelayText');
    if (sw) {
      sw.classList.toggle('on', !!bgmRelay);
      sw.classList.toggle('off', !bgmRelay);
      sw.setAttribute('aria-checked', bgmRelay ? 'true' : 'false');
    }
    if (swTxt) swTxt.textContent = bgmRelay ? 'ON' : 'OFF';
    return bgmTrackIndex;
  }

  function selectBgmTrack(index, opts) {
    bgmTrackIndex = normalizeBgmTrackIndex(index);
    try { storage.set(BGM_TRACK_KEY, String(bgmTrackIndex)); } catch (e) {}
    var turnedOn = !bgmEnabled;
    if (turnedOn) {
      bgmEnabled = true;
      try { storage.set(BGM_KEY, 'on'); } catch (e) {}
    }
    try {
      if (window.NativeBridge && typeof window.NativeBridge.selectBgmTrack === 'function') {
        window.NativeBridge.selectBgmTrack(bgmTrackIndex, true);
      } else if (bgmEnabled && window.NativeBridge && typeof window.NativeBridge.ensureBgmPlaying === 'function') {
        window.NativeBridge.ensureBgmPlaying();
      }
    } catch (e) {}
    renderBgmUi();
    if (!opts || !opts.silent) {
      toast('🎶 ' + bgmTrackLabel(bgmTrackIndex) + ' 재생' + (turnedOn ? ' (배경음악 ON)' : ''));
    }
    return bgmTrackIndex;
  }

  function setBgmRelay(relay, opts) {
    bgmRelay = normalizeBgmRelay(relay);
    try { storage.set(BGM_RELAY_KEY, bgmRelay ? 'on' : 'off'); } catch (e) {}
    try {
      if (window.NativeBridge && typeof window.NativeBridge.setBgmRelayMode === 'function') {
        window.NativeBridge.setBgmRelayMode(!!bgmRelay);
      }
    } catch (e) {}
    renderBgmPicker();
    if (!opts || !opts.silent) {
      toast(bgmRelay ? '🔁 6곡 자동 릴레이를 켰어요.' : '🔂 현재 곡을 반복해요.');
    }
    return bgmRelay;
  }

  function toggleBgmRelay() {
    return setBgmRelay(!bgmRelay);
  }

  function nextBgmTrack(opts) {
    var hasNative = window.NativeBridge && typeof window.NativeBridge.nextBgmTrack === 'function';
    if (hasNative) {
      try {
        window.NativeBridge.nextBgmTrack();
        bgmEnabled = true;
        try { storage.set(BGM_KEY, 'on'); } catch (e) {}
        var st = readNativeBgmState();
        if (st && (typeof st.track === 'number' || typeof st.index === 'number')) {
          bgmTrackIndex = normalizeBgmTrackIndex(typeof st.track === 'number' ? st.track : st.index);
          if (typeof st.relay === 'boolean') bgmRelay = st.relay;
        } else {
          bgmTrackIndex = normalizeBgmTrackIndex(bgmTrackIndex + 1);
        }
      } catch (e) {
        bgmTrackIndex = normalizeBgmTrackIndex(bgmTrackIndex + 1);
      }
    } else {
      bgmTrackIndex = normalizeBgmTrackIndex(bgmTrackIndex + 1);
      if (!bgmEnabled) {
        bgmEnabled = true;
        try { storage.set(BGM_KEY, 'on'); } catch (e) {}
      }
    }
    try { storage.set(BGM_TRACK_KEY, String(bgmTrackIndex)); } catch (e) {}
    renderBgmUi();
    if (!opts || !opts.silent) toast('⏭ ' + bgmTrackLabel(bgmTrackIndex) + ' 재생');
    return bgmTrackIndex;
  }

  function isBgmPickerOpen() { return !!bgmPickerOpen; }

  function openBgmPicker() {
    bgmPickerOpen = true;
    renderBgmPicker();
    var modal = document.getElementById('bgmPickerModal');
    if (modal) modal.classList.remove('hidden');
    return true;
  }

  function closeBgmPicker() {
    bgmPickerOpen = false;
    var modal = document.getElementById('bgmPickerModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }

  /* v2.0.7: 네이티브 곡 전환(릴레이 자동 다음 곡 · selectBgmTrack · nextBgmTrack) 시 UI 동기화 콜백 */
  window.__onBgmTrackChanged = function (idx, relay) {
    bgmTrackIndex = normalizeBgmTrackIndex(idx);
    if (typeof relay !== 'undefined' && relay !== null) bgmRelay = normalizeBgmRelay(relay);
    try { storage.set(BGM_TRACK_KEY, String(bgmTrackIndex)); } catch (e) {}
    try { storage.set(BGM_RELAY_KEY, bgmRelay ? 'on' : 'off'); } catch (e) {}
    renderBgmUi();
    return true;
  };

  /* ---------- 🔇 v1.6.4: 전체 음소거 (드로어 알림 설정 행 오른쪽 🔔 #btnGlobalMute · 상단바 🔇 #topMuteBadge) ----------
   * 켜면: BGM 정지 · 안내 음성(playTradeVoice) · 도우미 TTS(helper TTS) · 장 알림 발송을 모두 차단한다(NativeBridge.setGlobalMute).
   *   앱 안의 상단 알림 배너(#topAlertBanner / showTopAlertBanner)는 음소거 중에도 계속 표시된다.
   * 끄면: 빨간 대각선(#btnGlobalMute.muted)이 사라지고 BGM · 음성 · TTS · 장 알림이 다시 동작한다.
   * 값은 localStorage(stockchart.global_mute.v1)와 SharedPreferences(global_mute)에 저장한다. */
  var GLOBAL_MUTE_KEY = 'stockchart.global_mute.v1';
  var globalMute = false;
  var topAlertBannerTimer = null;

  function normalizeGlobalMute(v) {
    if (v === true || v === 1) return true;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'on' || s === 'yes';
  }

  function isGlobalMute() { return !!globalMute; }

  function loadGlobalMute() {
    var saved = null;
    try { saved = storage.get(GLOBAL_MUTE_KEY); } catch (e) { saved = null; }
    if ((saved === null || typeof saved === 'undefined' || saved === '') &&
        window.NativeBridge && typeof window.NativeBridge.isGlobalMute === 'function') {
      try { saved = window.NativeBridge.isGlobalMute(); } catch (e) {}
    }
    globalMute = normalizeGlobalMute(saved);
    return globalMute;
  }

  function syncGlobalMuteNative() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.setGlobalMute === 'function') {
        window.NativeBridge.setGlobalMute(!!globalMute);
      }
    } catch (e) {}
  }

  // v1.6.4: 앱 내 상단 알림 배너 — 전체 음소거 중에도 항상 표시한다.
  function showTopAlertBanner(msg) {
    var el = document.getElementById('topAlertBanner');
    var m = String(msg == null ? '' : msg);
    if (!el) return m;
    el.textContent = m;
    el.classList.remove('hidden');
    if (topAlertBannerTimer) { try { clearTimeout(topAlertBannerTimer); } catch (e) {} }
    topAlertBannerTimer = setTimeout(function () {
      var e = document.getElementById('topAlertBanner');
      if (e) e.classList.add('hidden');
    }, 3200);
    return m;
  }

  function hideTopAlertBanner() {
    var el = document.getElementById('topAlertBanner');
    if (el) el.classList.add('hidden');
    return true;
  }

  function renderGlobalMuteUI() {
    var btn = document.getElementById('btnGlobalMute');
    if (btn) {
      btn.classList.toggle('muted', !!globalMute);
      btn.setAttribute('aria-pressed', globalMute ? 'true' : 'false');
      btn.setAttribute('aria-label', globalMute ? '전체 음소거 켜짐 — 누르면 해제' : '전체 음소거');
      btn.setAttribute('title', globalMute ? '전체 음소거 켜짐 (알림 차단)' : '전체 음소거');
    }
    var badge = document.getElementById('topMuteBadge');
    if (badge) badge.classList.toggle('hidden', !globalMute);
  }

  function setGlobalMute(muted, opts) {
    globalMute = normalizeGlobalMute(muted);
    try { storage.set(GLOBAL_MUTE_KEY, globalMute ? 'on' : 'off'); } catch (e) {}
    syncGlobalMuteNative();
    syncBackgroundAlertsNative();
    renderGlobalMuteUI();
    if (!opts || !opts.silent) {
      if (globalMute) {
        try { stopHelperSpeech(); } catch (e) {}
        showTopAlertBanner('알림 차단 및 음소거 되었습니다.');
      } else {
        showTopAlertBanner('알림 활성화 및 음소거 해제되었습니다.');
      }
    }
    return globalMute;
  }

  function toggleGlobalMute(e) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    return setGlobalMute(!globalMute);
  }

  /* ---------- 🐜 개미굴 도우미 (v1.6.0 — 드로어 맨 아래 도우미 버튼 → #helperModal) ----------
   * 왼쪽 ☰ 드로어 맨 아래 왼쪽의 안경 쓴 개미 SVG 버튼(#btnDrawerHelper)을 누르면
   * 드로어를 닫고 개미굴 도우미 모달(#helperModal)을 연다.
   * 빠른 질문 칩 5개 + 입력창의 키워드(수익·보유·잔고·RSI·지지·저항·매수·매도·호가·충전·초기화·거래내역·
   * 목소리·노래·BGM·관리종목·다크모드·알림 등)를 인식해 답하고,
   * 내 모의투자 요약·수익·보유·잔고 질문에는 현재 저장된 현금·보유 종목 수·총 평가손익·실현 손익을 계산해 답한다.
   * v1.6.1: 🔑 AI 설정(#btnHelperKeyToggle → #helperKeyBox)에서 Gemini API 키를 저장하면 AI 모드(AI 연결됨)로
   *   https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent 로 질문을 POST 하고,
   *   키가 없으면 기존 내장 도우미(helperAnswerFor)로 즉시 답한다. */
  var helperOpen = false;
  var helperLog = [];
  var HELPER_WELCOME = '안녕하세요! 개미굴 도우미예요 🐜\n아래 빠른 질문을 누르거나 궁금한 걸 입력해 보세요. "내 수익 얼마야?", "RSI가 뭐야?" 처럼 물어봐도 돼요.';
  var HELPER_FALLBACK = '아직 그 질문은 잘 모르겠어요 😅\n아래 빠른 질문을 눌러 보거나 "수익", "보유", "잔고", "RSI", "지지", "저항", "매수", "매도", "호가", "충전", "초기화", "거래내역", "목소리", "BGM", "관리종목", "다크모드", "알림" 같은 키워드로 물어봐 주세요.';

  /* ---------- 🔑 Gemini API 키 설정 (v1.6.1 · v1.6.2: AQ. 키 지원 + 404 모델 자동 탐색 + Vertex Express 폴백) ---------- */
  var HELPER_KEY_STORAGE = 'stockchart.gemini_key.v1';   // localStorage 저장 키 (키는 내 폰에만 저장)
  var HELPER_KEY_URL = 'https://aistudio.google.com/apikey';
  var HELPER_GEMINI_MODEL = 'gemini-3.5-flash-lite';
  var HELPER_GEMINI_MODEL_ORDER = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];   // v1.6.2 · v1.6.5: 404(모델 없음) 시 /v1beta/models 목록에서 고르는 우선순위 (그다음 첫 번째 gemini-*)
  // v1.6.4 · v1.6.5: AI Studio(generativelanguage) 직접 모델 폴백 목록 — 404(또는 모델 미지원 400)가 나면 목록 조회가 실패/비어 있어도 이 순서로 v1beta(필요 시 v1) :generateContent 를 직접 호출한다. (이미 시도한 기본 모델 HELPER_GEMINI_MODEL 은 중복 제외)
  var HELPER_GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-3-flash', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  var HELPER_GEMINI_HOST = 'https://generativelanguage.googleapis.com';
  var HELPER_VERTEX_HOST = 'https://aiplatform.googleapis.com';
  var HELPER_VERTEX_MODEL_ORDER = ['gemini-2.5-flash', 'gemini-flash-latest'];   // v1.6.2: Vertex AI Express 폴백 모델 순서
  var HELPER_GEMINI_URL_BASE = HELPER_GEMINI_HOST + '/v1beta/models/' + HELPER_GEMINI_MODEL + ':generateContent';
  var HELPER_THINKING_TEXT = '생각 중...';
  var HELPER_TURNS_MAX = 6;              // Gemini contents 에 담는 최근 대화 문맥 최대 6턴
  var HELPER_GEMINI_SYSTEM = "당신은 주식 차트·모의투자 앱 '개미굴' 안의 친절하고 유능한 AI 도우미입니다. 한국어로 알기 쉽게 핵심 위주로 답하세요. 투자 조언이 아닌 참고 정보임을 염두에 두고 답하세요.";
  var helperGeminiRoute = null;           // v1.6.2: 성공한 엔드포인트/모델 조합 메모리 캐시 { kind: 'google' | 'vertex', model: '...' }

  // v1.6.2: 개미굴 앱 전체 기능 매뉴얼 — systemInstruction 에 함께 넣어 AI 가 메뉴·화면·버튼 이름·동작을 정확히 알게 한다.
  var HELPER_APP_MANUAL = [
    '[개미굴 (v2.2.1) 앱 기능 매뉴얼]',
    '1) 상단바: 맨 왼쪽 ☰ 메뉴 버튼 · 제목 `개미굴` 옆 APK 버전 배지(v2.0.4) · 제목 아래 `By KSH` · 장 상태 배지(장중 · 장 시작 전 · 장 마감 · 장 마감 · 시간외 · 휴장 — 주말은 휴장, 평일 마감 후는 장 마감, 시간외 거래가 열려 있을 때만 장 마감 · 시간외) · 오른쪽 `[ 🎶 1/6 | ON ]` 통합 알약 — 왼쪽 `🎶 1/6`(현재 곡 번호)을 누르면 6곡 BGM 곡 선택 모달(`#bgmPickerModal`: 6곡 목록 · 🔁 6곡 자동 릴레이 · ⏭ 다음 곡) · 오른쪽 `🎵 ON/OFF` 배경음악(BGM) 토글(기본 ON, 앱 시작 시 자동재생, 6곡 자동 릴레이 기본 ON, 체결·충전·초기화 목소리 알림이 나올 때 자동으로 볼륨을 줄였다가 복원 — 덕킹) · `새로고침` 버튼. 자동 갱신: 시세·지수 3초, 보유 종목 손익 5초, 추천·급등/급락주 15초, 뉴스 30초, 상세 화면 현재가·호가·분봉 3초.',
    '2) 왼쪽 ☰ 메뉴 순서: ① 🇰🇷 국장(한국 주식/KRW) ② 🇺🇸 미장(미국 주식/USD) — 모의투자 시장 버튼 라벨은 한국 주식/KOR · 미국 주식/USA ③ 🐜 내 개미 정보(모의투자 기록으로 계산한 개미 등급 Lv.N 배지 · 업적 배지 도감 34종) → 💼 모의투자 → 📅 수익률 캘린더(월별 일별 실현손익 달력 · 월간 손익·승률, 날짜를 누르면 그날 매매 내역) → 📊 매매 성과 리포트(모의투자 승률·실현손익·손익비·추이 그래프·종목별 성과를 보여 주는 전용 상세 화면) → 🗓️ 공모주 일정(공모주 청약·상장 일정 — 오늘 청약·상장 종목이 있으면 옆에 `오늘 N건` 배지) → 💧 물타기 계산기(보유·추가 수량으로 새 평단가 계산) → 💸 모의투자 수수료·세금 반영 → (구분선) → 💬 자유게시판(개미굴 유저 실시간 소통 공간 · 내 개미 닉네임으로 글·댓글 작성 · 관리자 📌 공지 상단 고정 · 수익인증 카드) → 🏆 수익률 랭킹(모의투자 수익률 명예의 전당 TOP 10 · 행을 누르면 다른 개미 프로필) → (구분선) → 🌙 다크모드 ④ 🌙 다크모드 ON/OFF(끄면 화이트(라이트) 테마) ⑤ 🔔 알림 설정(국장 평일 08:50 · 09:00 · 15:30 KST / 미장 미국 동부 평일 09:20 · 09:30 · 16:00, 알림 목소리 여자 핑크 / 남자 파랑 — 선택 시 "안녕하세요." 샘플 재생 · 알림 설정 행 오른쪽 🔔 버튼을 누르면 전체 음소거/알림 차단 — 상단바 🔇 표시, BGM·안내 음성·TTS·장 알림 차단, 앱 안 상단 알림 배너는 계속 표시) ⑥ 🔄 앱 업데이트 확인(새 버전이 나오면 앱을 켤 때 자동으로 확인 — 화면·기능만 바뀌는 업데이트는 상단 `⚡ 새 버전(vX.Y.Z) 준비 완료! [지금 적용]` 배너로 바로 적용되고, 앱을 새로 설치해야 하는 업데이트는 `새 버전 vX.Y.Z가 나왔어요!` 창에서 [지금 업데이트]를 누르면 APK 를 내려받아 설치 화면을 열어요 · 수동으로도 확인 가능) ⑦ 맨 아래 왼쪽: 안경 쓴 개미 `?` 도우미 버튼(누르면 이 도우미 창)',
    '3) 시장 화면(한국/미국 분리): 실시간 지수(코스피·코스닥 / S&P 500·나스닥·다우존스) · 🔥 오늘의 추천종목 TOP 5(RSI 70 이상 `과열 주의`, 60 이상 `단기 과열`) · 📰 관심 종목 실시간 뉴스(국장/미장 분리, 더보기·30초 자동 갱신) · 탭 4개: 관심 종목(사용자 카테고리 생성 · 테마 일괄/개별 추가 · 한국 주식은 카테고리 아래 `주목받는 테마` 카드에서 상승·하락·거래량 TOP 5 테마를 누르면 관련주 현재가·등락률 표시) · 오늘 급등주 · 오늘 급락주(급등주와 같은 UI로 하락률 상위) · 종목 검색',
    '4) 종목 상세: 오른쪽 위 새로고침(⟳) 버튼 옆 하트 버튼 — 빈 하트(미등록)일 때 누르면 나의 관심 종목에 추가(빨간 하트), 빨간 하트(등록됨)일 때 누르면 관심종목에서 해제 · 캔들차트 헤더 오른쪽(시세 구분 문구 왼쪽) 작은 `⚙️` 버튼 → `차트 설정` 모달(상단지표: 이동평균·일목균형표·볼린저밴드·매물대분석·엔벨로프·파라볼릭 SAR / 하단지표: 거래량·RSI·MACD·OBV·스토캐스틱·CCI·DMI·윌리엄스 R / 설정: 내 평단가선·구매/판매 표시·거래량 이동평균선·최고가/최저가·로그 스케일·봉 카운트다운·차트하단 컨트롤바, 하단 `초기화`·`확인`) · 차트 탭 `일봉`·`주봉`·`월봉`·`1분`·`5분`·`15분`·`60분`(한국·미국 모두 분봉 지원, 미국은 일봉+분봉 · 분봉은 기본 캔들차트, 분봉일 때 `⚙️` 왼쪽 `📈 캔들` 버튼으로 `📉 선` ↔ `📈 캔들` 전환) · 모의투자 보유 종목은 차트에 `내 평단` 가로 점선·라벨 배지 표시(기본 ON · 설정에서 끄기 가능) · 캔들차트 아래 호가창 10단계(한국 전용) · 지지선·저항선 · 외국인 매수·매도 비율(한국 전용) · `관리` 배지(관리종목) · `최종 분석 한 줄` 카드 · 상세 맨 밑 `🐜 모의투자 주문` 카드(단가·수량·금액·비율·매수/매도) · 캔들차트는 두 손가락 핀치로 확대·축소, 한 손가락 가로 드래그로 좌우 이동, 탭·길게 누르기로 십자선 시세, 더블탭으로 기본 보기 리셋(데스크톱 휠 줌)',
    '5) 💼 모의투자: 첫 설치 시 모의투자 자금 0원(시드머니 충전으로 시작 · 원화 지갑, 미국 주식은 환율로 원화 환산) · 맨 위 국장·미장 통합 `📊 총 투자 손익률` 카드(누르면 손익 상세보기 모달) · `📜 주식 거래내역`(1개월 단위 ◀ ▶ 이동, 매수 평균가 → 매도가·실현 손익·수익률, 전체/매수/매도 필터) · 보유 종목 카드가 `📊 포트폴리오 비중` 도넛 차트 통합 카드로 바뀜(총 평가자산 · 국내/미국/현금 비중 · SVG 도넛 구멍에 최대 비중 · 통합 리스트의 각 종목 줄을 누르면 해당 종목 상세로 이동, 현금 (예수금) 행 포함) · 주문: 지정가(희망 매수가·매도가)·`현재가` 복귀·주문 금액·비율 버튼(10% / 25% / 50% / 최대)·`보유 전량` → `매수`/`매도` 확인 팝업에서 `확인` 시 체결 → 체결 알림 + 목소리 안내 · 맨 아래 시드머니 충전(위 줄 마이너스 `-50만` `-100만` `-500만` `-1,000만` → 아래 줄 플러스 `+50만` `+100만` `+500만` `+1,000만` 누적·감액 후 `확인`을 눌러야 반영, 마이너스는 0원 미만으로 내려가지 않음 · `충전 예정` 액수 옆 `되돌리기` 버튼은 예정 금액만 0원으로 되돌림 · 최대 충전금액은 3천만원 입니다.) · `초기화` 버튼(확인 팝업 `확인` 후 보유종목·거래내역·투자금 0원으로 초기화 + "초기화 완료되었습니다." 알림/음성)',
    '5-2) v1.9.0 분봉·평단가선·매매 성과 리포트·백그라운드 시세 감시: 차트에서 `1분`·`5분`·`15분`·`60분` 봉 선택(X축·십자선 툴팁에 `MM/DD HH:MM` 날짜+시간, 장 마감·주말에는 최근 거래일 분봉 표시 · v2.2.0부터 분봉은 기본 캔들차트). 보유 종목 차트에 `내 평단 72,500원`·`$185.20` 가로 점선+라벨 배지(⚙️ 차트 설정 → 설정 → 내 평단가선 ON/OFF · 기본 ON). 왼쪽 ☰ `📊 매매 성과 리포트` → 기간(전체·이번 달·최근 7일)·시장(전체·🇰🇷 국내·🇺🇸 미국) 필터, 누적 실현손익, 매도 기준 승률(익절/손절/본전 횟수), 평균 수익 vs 평균 손실, 손익비(Profit Factor), 실현손익 추이 그래프, 최고 수익·최대 손실 종목, 종목별 상세 성과, 최근 실현손익 체결 내역. 왼쪽 ☰ `알림 설정`에 `백그라운드 시세 감시` ON/OFF(기본 ON — 앱이 꺼져 있어도 약 15분마다 목표가·±5% 급등락을 확인해 휴대폰 알림, 전체 음소거 중에는 발송하지 않음).',
    '5-3) v1.10.0 홈 화면 위젯·모의투자 수수료·세금 반영·미국 환율 배지·배당 정보: 휴대폰 홈 화면에 `개미굴` 위젯(시안 1 · 통합형 4×2)을 추가하면 금색 개미+`개미굴` 헤더(우측 `HH:MM 갱신` 시각 · ↻ 새로고침 버튼 — 누르면 네이버 금융 시세를 바로 다시 받아 갱신), 지수 3칸(코스피·코스닥·나스닥 숫자+등락률 빨강/파랑), 하단 좌측 `내 모의투자`(총 평가손익 원 · 수익률 배지 `▲ +12.4%`/`▼ -3.1%` · 보유 종목 수/물가 환산 한 줄), 하단 우측 `관심종목` 최대 3개(종목명·현재가·등락률 배지, 없으면 안내 문구)를 보여 줘요. 위젯 본문을 누르면 개미굴 앱이 열리고 약 30분마다 자동 갱신해요. 왼쪽 ☰ `💸 모의투자 수수료·세금 반영` 스위치(기본 OFF)를 켜면 모의투자 매수·매도(즉시 체결·예약 주문 자동 체결 모두)에 수수료·세금이 반영돼요 — 국내 매수 수수료 0.015% · 매도 수수료 0.015% + 거래세 0.18%(매도 총 0.195%), 미국 매수·매도 각 0.25%(달러 기준 · 원화 환산). 주문 예상 금액(`#tradeCost`)·주문 확인 창·거래내역·실현손익에도 수수료·세금이 표시되고, 비율/최대 버튼도 매수 수수료를 고려해 잔고를 넘지 않게 계산해요. 스위치가 꺼져 있으면 기존처럼 수수료 0원으로 거래해요. 미국 주식 화면 상단 지수 바 위에는 `💵 1달러 = 1,340.2원` 실시간 USD/KRW 환율 배지(전일 대비 등락폭·등락률, 3초 주기 갱신, 국내 화면에서는 숨김)가 표시돼요. 국내·미국 종목 상세 화면에는 `💰 배당 정보` 섹션(배당수익률 · 주당 배당금, 미국은 배당락일·배당 지급일 추가, 무배당이면 `배당 없음`)이 표시돼요.',
    '5-4) v1.10.1 위젯 수정: 홈 화면 `개미굴` 위젯(4×2)이 칸 전체 높이를 꽉 채우고(아래 빈 공간 없음), 글씨가 커졌어요(헤더 15sp · 지수 수치 14sp 굵게 · 내 모의투자 손익 18sp 굵게 + 수익률 배지는 금액 아래 줄 · 관심종목 12.5sp). 국내 주식 화면을 보고 있어도 나스닥 지수가 위젯에 표시돼요.',
    '5-5) v1.10.2 포트폴리오 도넛 · 수익률 캘린더 · 물타기 계산기: 💼 모의투자 화면의 보유 종목 카드가 `📊 포트폴리오 비중` 도넛 차트 통합 카드로 바뀌었어요 — 한국/미국 구분 없이 전체 보유 종목과 원화 예수금(현금)을 합친 총 평가자산(보유 N종목 + 현금)과 `국내 XX% · 미국 XX% · 현금 XX%`, 가운데 SVG 도넛(구멍에 최대 비중 종목명·%), 아래 통합 리스트(색상 점 · 종목명 · 비중 % · `N주 · 평단 OOO원` · 평가액 · 수익률 · ›)를 보여 주고, 종목 줄을 누르면 해당 종목 상세(차트·매도)로 이동해요. 미국 주식은 현재 환율로 원화 환산하고, 맨 아래 `현금 (예수금)` 행에는 주문 가능 금액을 표시해요. 왼쪽 ☰ `📅 수익률 캘린더`를 누르면 월별 손익 달력이 열려 ◀ YYYY년 M월 ▶ 이동, 월간 실현손익·월간 승률을 보여 주고, 일요일 빨강·토요일 파랑 7열 달력에서 매도 실현손익이 있는 날은 수익이면 연한 빨강 배경 + `+XX만`/`+X,XXX원`, 손실이면 연한 파랑 배경 + `-XX만`/`-X,XXX원`으로 표시돼요. 날짜를 누르면 선택 테두리가 강조되고 달력 아래 `M월 D일 (요일) 매매 내역` · 일별 합계 · 그날 거래 목록(종목명 · 매수/매도 · 수량 · 실현손익 · 수익률)이 표시돼요. 종목 상세 `🐜 모의투자 주문` 카드 헤더의 `💧 물타기 계산` 또는 왼쪽 ☰ `💧 물타기 계산기`를 누르면 물타기 · 평단가 계산기(#avgDownModal)가 열려요 — `수량으로 계산`/`금액으로 계산` 모드, 추가 매수 단가(현재가 자동 입력 · 수정 가능), 빠른 추가 버튼(+10주/+50주/+100주 또는 +100만/+500만/+1,000만 · 미국 주식은 달러 기준), 실시간 `예상 새 평단가`(기존 → 새 평단, 얼마·몇 % 낮아지는지), `본전까지 필요 상승률`, `합산 보유 수량 / 총 투자금`을 보여 주고 `이 수량(N주)으로 바로 매수 주문하기`를 누르면 해당 종목 상세로 이동해 주문 카드의 매수 수량 칸에 수량이 자동으로 입력돼요. 드로어에서 열면 보유 종목을 고르거나 직접 입력할 수 있어요.',
    '5-1) v1.8.0 예약 주문·알림·업데이트 공지: 종목 상세 `🐜 모의투자 주문` 카드에 `즉시 체결` | `예약 주문` 전환 버튼 — 예약 주문은 매수 지정가 이하 자동 체결 · 매도는 `목표가 이상 익절` / `지정가 이하 손절` 조건으로 자동 체결, 미체결 예약 주문은 모의투자 화면 `⏳ 예약 주문 (미체결)` 카드와 주문 카드 아래에서 `취소` 가능. 종목 상세 `🔔 목표가 알림`에서 상한·하한 목표가 설정·해제(도달 시 상단 배너 + 휴대폰 알림). 왼쪽 ☰ 알림 설정에 `관심종목 급등락(±5%) 알림` ON/OFF(기본 ON). 드로어 `🔄 앱 업데이트 확인` 아래 `📢 업데이트 공지` 버튼 → 최신 버전 변경사항·최근 버전 이력 모달. 지수 카드는 주말에 닫혀 있으면 `휴장` 표시.',
    '5-6) v2.0.0 딥 네이비 × 골드 UI 리뉴얼 · AI 매매 가이드라인 · 내 개미 정보: 전체 화면·모달·드로어가 딥 네이비 × 골드(라이트는 아이보리·크림 + 딥 네이비 포인트 + 골드 보더)로 리뉴얼됐고, 카드 제목 왼쪽에 작은 골드 세로 포인트 바(3px × 18px), 상단에 딥 네이비 배지 안 금색 개미 로고가 있어요. 종목 상세 맨 위 `🤖 AI 매매 가이드라인` 버튼 → Gemini API 키가 등록되어 있을 때만 동작하며(키가 없으면 `Gemini API 키를 등록해야 AI 매매 가이드라인을 사용할 수 있어요.` 안내 + `🔑 API 키 설정하러 가기` 버튼으로 도우미의 API 키 입력 창으로 이동), 최근 60일 일봉·이동평균(5/20/60일)·RSI(14)·MACD·거래량·고점/저점·현재가 JSON으로 AI 분석을 받아 추세 요약 · 3개 가격 구간(1차·2차 분할 매수 구간 / 목표 익절 구간 / 손절·리스크 관리 기준선) · 핵심 체크 포인트 3가지를 보여 줘요. 각 구간의 `매수 예약`·`매도 예약`·`알림 설정` 원터치 버튼으로 가격이 자동 세팅되고, `🤖 가이드라인대로 모의투자 자동 세팅` 버튼으로 분할 매수 예약(매수 가능 수량의 20% 또는 1주)·목표 익절 예약 매도(보유 50% 또는 1주)·예약 손절(보유 수량)·목표가 알림을 수량 조절 확인 창을 거쳐 한 번에 등록해요. 왼쪽 ☰ 메뉴 `내 개미 정보`(Lv.N 배지 · 모의투자 관련 메뉴 바로 위)를 누르면 개미 등급 5단계(Lv.1 일개미 · Lv.2 정찰개미 · Lv.3 병정개미 · Lv.4 부자개미 · Lv.5 여왕개미) 현재 등급·다음 등급 진행 바·남은 조건과 업적 배지 도감 30종(달성 완료 금색 / 미달성 회색)을 2열 그리드로 보여 줘요.',
    '5-7) v2.0.1 공모주 일정: 왼쪽 ☰ 메뉴의 `📅 수익률 캘린더` 바로 아래 `🗓️ 공모주 일정` 버튼(오늘 청약·상장 종목이 있으면 옆에 `오늘 N건` 배지)을 누르면 `#ipoScheduleModal` 모달이 열려요. 상단 헤더 `공모주 일정` + 부제 `매일 오전 8:00 자동 업데이트 · 확정 정보 기준` + 마지막 업데이트 시각(`updatedAt`) + `↻ 새로고침` 버튼. 섹션 1 `오늘 청약 · 상장` — `청약 중` 빨강 배지 / `오늘 상장` 파랑 배지, 종목명, 확정 공모가, 청약일, 상장일, 주관 증권사 전부, 기관 경쟁률·의무보유 확약(오늘 종목이 없으면 `오늘 청약·상장 종목이 없어요`). 섹션 2 `예정 공모주` — 다음 청약일 순으로 종목명, 확정/희망 공모가, 청약일·상장 예정일, 주관 증권사, 기관 경쟁률을 보여 줘요. 데이터는 GitHub `tutle001-cell/gaemigul-releases` 의 `ipo.json` 에서 읽어오며(매일 오전 8:00 자동 동기화 · 확정 공시 기준), 비어 있거나 네트워크 실패 시 안내 문구와 `다시 시도` 버튼을 보여 줘요.',
    '5-8) v2.0.2 공모주 AI 평가 · 추천종목 가로선 제거: 공모주 일정(`#ipoScheduleModal`)의 각 공모주 카드(`오늘 청약 · 상장` · `예정 공모주`)에 `🤖 AI 평가` 버튼이 있어요. Gemini API 키가 없으면 `Gemini API 키를 등록해야 AI 공모주 평가를 사용할 수 있어요` 안내와 `🔑 API 키 설정하러 가기` 버튼이 나오고, 키가 있으면 공개 공모 정보(공모가·밴드·청약일·상장일·주관사·기관 경쟁률·의무보유 확약·스팩 여부 단서)만으로 종합 의견 배지(`수급 양호 · 청약 고려` / `보통 · 신중 검토` / `수요예측 발표 전`)와 핵심 포인트 2~3줄을 카드 아래 인라인으로 보여 줘요(예상 상장가·목표 수익률 예측 없음). 모달 하단과 AI 결과에 `※ 공개된 공모 조건·수요예측 정보 기반 AI 참고용 분석이며, 청약 여부와 투자 판단의 책임은 본인에게 있습니다.` 안내가 표시돼요. 또한 `🔥 오늘의 추천종목 TOP 5` 헤더 아래 가로선이 제거되고, 라이트 모드와 다크 모드의 추천종목 카드 여백·패딩·라운드·간격이 동일해졌어요.',
    '5-9) v2.0.3 상단 시장 배지 카드 제거: 한국 주식·미국 주식 화면의 지수 카드 바로 위에 있던 작은 시장 배지 카드(`🇰🇷 한국 주식/KOR` · `🇺🇸 미국 주식/USA`)가 없어졌어요. 지수 카드가 바로 위로 올라오고(한국 주식 화면에는 빈 여백 없음), 미국 주식 화면의 실시간 원/달러 환율 배지(`💵 1달러 = …`)는 그대로 표시돼요. 시장 전환은 왼쪽 ☰ 메뉴의 `국장`·`미장`에서 해요.',
    '5-10) v2.0.4 내 개미 닉네임 · 자유게시판: `🐜 내 개미 정보` 모달 맨 위 `내 개미 닉네임`에서 2~12자 닉네임을 저장하면 드로어와 💬 자유게시판 글·댓글 작성자에 `닉네임` + 현재 등급(`Lv.N`)이 자동으로 표시돼요. 왼쪽 ☰ 메뉴 `💬 자유게시판`을 누르면 말머리 탭 `전체`·`자유`·`국장`·`미장`·`수익인증`, 목록 카드(말머리 배지·제목·본문 미리보기·닉네임+Lv.N 배지·좋아요 수·댓글 수·시간)가 보이고, `+ 글쓰기`로 글을 쓰면(제목·내용·숫자 4자리 삭제 비밀번호) 글이 등록돼요. 상세 화면에서 `👍 좋아요`(1기기 1회), 댓글 목록·댓글 작성(댓글 내용 + 비번 4자리), `🗑 삭제`(삭제 비밀번호 해시 일치 시)가 돼요. 닉네임이 없으면 `내 개미 정보에서 닉네임을 먼저 정해 주세요!` 안내와 `🐜 닉네임 정하러 가기` 버튼이 나와요. 사칭 금지어(`운영자`·`관리자`·`GM`·`admin`·`staff`·`공식` 등)가 닉네임에 있으면 저장이 막히고(관리자 비밀번호를 입력해 인증한 경우만 예외), 비속어·욕설(초성·우회 포함)은 닉네임·글 제목·본문·댓글에서 막혀요. 관리자 인증 후에는 게시판 글·댓글을 비밀번호 없이 삭제할 수 있어요.',
    '5-11) v2.0.5 로그인·회원가입·클라우드 저장·관리자: 앱을 열면 오프닝 스플래시 다음에 로그인 화면(`#authScreen`)이 나와요. 아이디·비밀번호를 넣고 `로그인`(자동 로그인 유지 체크박스 기본 ON — 켜 두면 다음에 앱을 열어도 바로 로그인돼요), 처음이면 `회원가입하기`를 눌러 아이디(영문·숫자 4~16자)·비밀번호(6자 이상)·비밀번호 확인·초기 닉네임(2~12자)을 넣고 `가입 완료`를 누르면 돼요. `admin`·`gm`·`운영자`·`관리자`·`staff`·`system` 같은 사칭 금지어와 비속어는 아이디·닉네임에 쓸 수 없어요. 로그인하면 내 계정의 관심종목 카테고리·모의투자·거래내역·닉네임이 클라우드에서 복원되고, 바꿀 때마다 약 1.5초 뒤 자동 저장 + 60초마다 최근 활동 시간이 갱신돼요. 정지(벤)된 계정은 `이용이 정지된 계정입니다. 관리자에게 문의하세요.` 안내와 함께 로그아웃돼요. `🐜 내 개미 정보` 맨 아래 `계정 정보(ID)`·`지금 클라우드 저장`·`로그아웃` 버튼이 있고, 관리자 계정(admin3240)으로 로그인하면 `👑 관리자` 배지와 관리자 대시보드(현재 접속 중인 회원 · 전체 회원 목록 · 🚫 벤/✅ 해제 · 🔑 임시 비번 초기화)가 보이며 자유게시판 글·댓글을 비밀번호 없이 확인 대화상자만으로 바로 삭제할 수 있어요.',
    '5-12) v2.0.6 수익률 랭킹·공지 고정·다른 개미 프로필·수익인증 카드·관리자 대시보드 분리: 왼쪽 ☰ 메뉴 커뮤니티 영역(`💬 자유게시판` 바로 아래)에 `🏆 수익률 랭킹` 버튼이 추가돼 전체 회원의 모의투자 수익률 `(총자산 − 원금) ÷ 원금 × 100` 상위 TOP 10(정지 계정·원금 0원 제외, 동률 시 총자산 → 매도 횟수 순)을 보여 줘요 — `🥇🥈🥉` 순위 · 닉네임(없으면 `익명개미`) · `Lv.N` 등급 배지 · 수익률(빨강/파랑), 내 계정은 강조 표시. 행을 누르면 `🐜 개미 프로필` 모달에서 그 개미의 닉네임 · `Lv.N 등급명` · `👑 관리자` 배지 · 모의투자 수익률과 매도 거래 수(원금 없으면 `모의투자 시작 전`) · 업적 배지 `업적 N / 30 달성` 칩을 볼 수 있어요(자유게시판 글·댓글 작성자 닉네임을 눌러도 같은 프로필이 열려요). 관리자 계정(admin3240)으로 로그인하면 글쓰기 말머리에 `📌 공지`가 생기고, `공지` 글은 모든 목록에서 금색 테두리 · `📌 공지` 배지로 항상 최상단에 고정돼요(말머리 탭: 전체 · 📌 공지 · 자유 · 국장 · 미장 · 수익인증). `수익인증` 말머리로 글을 쓸 때는 `📊 내 수익 종목 첨부 (선택)`에서 보유 종목(평가손익)이나 최근 매도 실현손익을 골라 토스증권 스타일 수익인증 미니 카드(종목명 · 보유/실현 배지 · 수익률% · 손익 금액)로 글에 붙일 수 있어요. 또한 관리자 대시보드(접속자 · 회원 목록 · 벤/해제 · 임시 비번 초기화)는 `🐜 내 개미 정보`에서 빠져나와 드로어 맨 아래 `도우미` 버튼 오른쪽 옆 `👑 관리자` 버튼(admin3240 로그인 시에만 표시) → `#adminDashboardModal` 전용 모달로 이동했고, `내 개미 정보`에는 `👑 관리자` 배지와 `ID: admin3240`만 남아요. 관리자 대시보드 맨 위 `🎟️ 회원가입 초대 코드` 카드에서 초대 코드를 설정(입력 + 저장 · 🎲 랜덤 생성 · 해제)하면 회원가입 화면(`#authSignupPanel`)의 `초대 코드`(`#authSignupInvite`) 입력값(대문자·공백 trim)이 일치할 때만 가입할 수 있어요(미설정이면 누구나 가입 가능, 불일치 시 `올바른 초대 코드를 입력해 주세요.`). 금색 배경 버튼·활성 칩은 글자가 진한 네이비(#0B111E)로 또렷하게 보여요.',
    '5-13) v2.0.7 6곡 BGM 릴레이·상단 통합 알약: 상단바의 배경음악 버튼이 `[ 🎶 1/6 | ON ]` 통합 알약으로 바뀌었어요. 왼쪽 `🎶`(현재 곡 번호 `1/6`)를 누르면 곡 선택 모달(`#bgmPickerModal`)이 열려요 — 헤더 `🎶 배경음악 (6곡)`, `🔁 6곡 자동 릴레이` 스위치(기본 ON — 한 곡이 끝나면 다음 곡으로 자동 재생, 끄면 현재 곡 반복), `⏭ 다음 곡` 버튼, 6곡 목록(차분한 로파이 기본 · 재즈 피아노 1 · 카페 브러시 · 재즈 피아노 2 · 레이트 나이트 · 로파이 2 · 빗소리 포커스 · 시티팝 1 · 모닝 그루브 · 신스팝 2 · 프레시 포커스, 장르 태그 로파이/재즈/시티팝/신스팝)이에요. 현재 재생 중인 곡은 금색 테두리와 ▶ 재생 중으로 강조되고, 곡을 누르면 바로 그 곡으로 바뀌어 재생돼요(BGM이 꺼져 있었으면 자동으로 켜져요). 오른쪽 `ON/OFF`(`🎵 ON/OFF`)를 누르면 배경음악을 바로 켜고 끄고, 선택한 곡과 릴레이 설정은 저장돼 앱을 다시 열어도 유지돼요. 닫기(✕ · 배경 탭 · 뒤로가기), 체결·충전·초기화 목소리·도우미 TTS 덕킹, 전체 음소거·볼륨 설정은 그대로예요. 또한 왼쪽 ☰ 메뉴에서 `💬 자유게시판` 제목 옆 닉네임 배지는 없어지고, `🐜 내 개미 정보` 옆 등급 배지에는 닉네임이 있으면 `닉네임 · Lv.N`(예: `Admin · Lv.1`), 없으면 `Lv.N` 만 표시돼요(요약 줄은 `일개미 · 업적 N/30 달성`).',
    '5-14) v2.0.8 상단 BGM 알약 구분선 제거: 상단바 배경음악 알약(`🎶 2/6` · `ON`) 가운데의 세로 구분선이 없어졌어요. 이제 번호와 ON/OFF 는 여백으로만 나뉘고, 좁은 화면에서도 `2/6` 숫자가 잘리거나 `ON` 과 겹치지 않아요.',
    '5-15) v2.0.8 모의투자 수수료·세금 반영 항상 적용: 모의투자 수수료·세금은 이제 항상 반영돼요(국내 매수 0.015% · 매도 수수료 0.015% + 거래세 0.18% / 미국 매수·매도 각 0.25%). 왼쪽 ☰ 메뉴에 있던 `💸 모의투자 수수료·세금 반영` 행과 ON/OFF 토글은 없어졌고, 주문·모의투자 화면의 수수료·세금 안내는 그대로 보여요.',
    '5-16) v2.0.8 업적 배지 변경: 업적 배지 도감의 `백억 자산가` 배지가 `주식 마스터`로 바뀌었고, 달성 조건은 `총 자산 10억 원 돌파`(총자산 1,000,000,000원 이상)예요.',
    '5-17) v2.0.8 휴장 시 즉시 체결 제한·예약 주문은 장중에만 체결: 해당 시장이 휴장·장 마감(CLOSE)이면 즉시 매수·매도를 할 수 없고 `현재 휴장(장 마감) 상태라 즉시 체결할 수 없어요. 예약 주문을 이용해 주세요!` 안내가 나와요. 예약 주문은 휴장 중에도 등록되며, 대기 중인 예약 주문은 장중(OPEN)일 때 조건에 닿아야 체결돼요. 백그라운드 시세 감시(약 15분)에서도 장중일 때만 예약 주문을 자동 체결하고 `🎉 예약 주문 체결 알림`을 보내며, 앱을 다시 열면 잔고·보유종목·거래내역·수익률 캘린더에 자동 반영돼요.',
    '5-18) v2.0.9 자유게시판 사진 첨부: 글쓰기 폼의 `📷 사진 첨부 (1장)` 버튼을 누르면 사진을 1장 고를 수 있어요(앱에서는 안드로이드 갤러리/파일 선택기가 열려요). 고른 사진은 최대 가로·세로 800px 로 줄이고 JPEG 품질 0.72 로 자동 압축돼 글쓰기 폼 안에 작은 미리보기 + `✕ 사진 제거` 버튼으로 보여요. 이미지가 아니거나 너무 큰(12MB 초과) 파일은 안내와 함께 막혀요. 등록하면 글 내용(`content`) 안에 `[[IMG:data:image/jpeg;base64,...]]` 마커로 저장돼 추가 저장소가 필요 없고, 목록 카드에는 둥근 썸네일(`📷 사진` 배지), 글 상세에는 둥근 이미지가 보이며 사진을 누르면 전체 화면으로 크게 볼 수 있어요(✕·배경 탭·뒤로가기로 닫기). `data:image/` 로 시작하는 검증된 이미지 주소만 표시해 위험한 값은 차단해요.',
    '5-19) v2.0.9 공지글 좋아요·댓글 제한: `공지` 말머리 글 상세 화면에서는 `👍 좋아요` 버튼과 댓글 입력창이 보이지 않고 `📌 공지글에는 좋아요와 댓글을 작성할 수 없어요.` 안내가 표시돼요. 목록 카드에서도 공지 글은 좋아요·댓글 수 대신 `📌 필독 공지` 로 표시돼요.',
    '5-20) v2.0.9 공지글 삭제는 관리자만: `공지` 글의 `🗑 삭제` 버튼은 관리자 계정으로 로그인했을 때만 보이고, 관리자 계정이 아니면 삭제할 수 없어요(`📌 공지글은 관리자만 삭제할 수 있어요.`).',
    '5-21) v2.0.9 업적 배지 도감 변경(총 34종): 총자산 배지 2종이 바뀌었어요. `천만 자산` 배지는 `부자 개미`(달성 조건 `총 자산 1억 원 돌파`, 총자산 1억 원 이상)로, `주식 마스터` 배지는 `재벌 개미`(달성 조건 `총 자산 3억 원 돌파`, 총자산 3억 원 이상)로 바뀌었어요. 맨 밑에는 고난도 업적 4종이 추가돼 업적 배지 도감이 총 34종(`N / 34 달성`)이 됐어요 — 👑 `전설의 개미`(누적 실현수익 1억 원 돌파) · 💎 `다이아 손`(단일 매도 수익률 +100% 달성) · 🔥 `무패의 승부사`(매도 거래 10연속 익절 달성) · 🦅 `백전노장`(모의투자 매도 거래 100회 돌파). (v2.0.10에서 `전설의 개미`는 2억 원 돌파, `무패의 승부사`는 20연속 익절 달성으로 상향됐어요 — 5-26 참고)',
    '5-22) v2.0.9 내 개미 대표 칭호: `🐜 내 개미 정보`의 업적 배지 도감에서 달성한 배지를 누르면 대표 칭호로 장착되고(다시 누르면 해제) `[💎 다이아 손]` 처럼 골드 칭호 배지로 닉네임 옆에 표시돼요. 장착한 칭호는 폰과 클라우드(`app_data.antTitle`)에 자동 저장·복원되며, 자유게시판 글·댓글과 수익률 랭킹·다른 개미 프로필에서도 닉네임 옆에 `[칭호]` 배지로 보여요.',
    '5-23) v2.0.9 시드머니 최대 충전 3천만 원: 모의투자 시드머니 최대 충전금액이 1억 원에서 3천만 원으로 줄었어요. 누적 충전 원금 기준이며, 한도에 도달하면 `최대 충전금액은 3천만원 입니다.` 안내가 나오고 초기화하면 다시 0원부터 충전할 수 있어요.',
    '5-24) v2.0.9 주간 모의투자 리그: 왼쪽 ☰ 메뉴 `💬 자유게시판` 바로 밑 `⚔️ 주간 모의투자 리그` 버튼을 누르면 이번 주 월요일 00:00 KST 이후의 매도 거래만 모아 주간 실현손익 합계와 실현수익률 순위 TOP 10을 보여 줘요. 이번 주 실현손익 0원 이상인 개미만 표시되고, 기간 배지와 `※ 순위는 투자 금액이 아닌 이번 주 매도 실현수익률(%) 기준으로 매겨집니다. (동점 시 수익 금액 → 매도 횟수 순)` 안내, 행 탭 → 개미 프로필을 지원해요.',
    '5-25) v2.0.9 모의투자 초기화 실수 방지 입력 잠금: 모의투자 지갑 `초기화` 확인 창에 입력칸(`placeholder="초기화"`)과 `진행하려면 아래에 \'초기화\'를 입력해 주세요.` 안내가 나와요. 입력칸에 정확히 `초기화`(앞뒤 공백 제외)를 입력해야 빨간 `초기화` 버튼이 활성화되고, 빈칸이거나 다른 글자면 비활성/차단돼요.',
    '5-28) v2.1.1 OTA 첫 핫 업데이트 테스트: APK 재설치 없이 웹 번들만 v2.1.1(otaCode 4901)로 올린 첫 OTA 업데이트예요. 적용되면 상단 버전 배지가 `v2.1.1`로 바로 바뀌고, 관심종목·모의투자 기록·설정·배경음악은 그대로 유지돼요. `📌 공지` 글 상세에서는 관리자 계정으로 로그인했을 때만 `🗑 삭제` 옆에 `✏️ 수정` 버튼이 보이고, 누르면 기존 제목·본문·사진이 채워진 수정 화면에서 `수정 완료`로 공지글을 고칠 수 있어요(일반 계정에서는 보이지 않아요).',
    '5-29) v2.1.3 공지사항 메뉴 분리·새 공지 알림 배지: 왼쪽 ☰ 메뉴 커뮤니티 영역 맨 위에 `📌 공지사항`(`#btnDrawerNotice`, 부제 `개미굴 필독 공지 · 운영 안내`) 메뉴가 추가돼요. 누르면 전용 공지사항 화면(`#noticeBoardModal`)이 열려 `공지` 말머리 글만 보여요 — 좋아요·댓글은 없고 `📌 공지글에는 좋아요와 댓글을 작성할 수 없어요.` 안내만 표시돼요. 관리자 계정(admin3240)으로 로그인했을 때만 `+ 공지 작성` 버튼과 글 상세의 `✏️ 수정` · `🗑 삭제` 버튼이 보이고, 일반 계정에서는 어느 버튼도 보이지 않는 읽기 전용이에요. `💬 자유게시판`에서는 공지글이 빠지고 일반 글만 보이며(말머리 탭 `전체` · `자유` · `국장` · `미장` · `수익인증`, 글쓰기에도 `📌 공지` 말머리 없음) 공지 작성은 `📌 공지사항` 화면에서만 할 수 있어요. `📌 공지사항` 버튼 옆 숫자 배지(`#drawerNoticeBadge`)는 안 읽은 새 공지 개수를 보여 주고(없으면 숨김), 공지사항을 한 번 열면 최신 공지까지 읽음 처리돼 0으로 사라져요.',
    '5-30) v2.1.4 운영 보호 계정 추가: 관리자 대시보드에서 `개미볶음밥`·`개미버거` 계정은 벤(차단)·임시 비번 초기화 버튼이 보이지 않고 `이 계정은 변경할 수 없습니다.` 안내만 표시돼요. 보호 계정 목록은 앱 업데이트 확인 때 최신 목록을 자동으로 받아와 반영하므로, 새 보호 계정이 추가돼도 앱을 새로 설치하지 않아도 바로 보호돼요.',
    '5-31) v2.1.5 실시간 채팅 · 사진 전송 · 안 읽은 채팅 배지: 왼쪽 ☰ 메뉴 커뮤니티 영역 `💬 실시간 채팅`(`#btnDrawerChat`, 부제 `개미굴 개미들과 실시간으로 이야기해요`, `💬 자유게시판` 바로 아래 · `⚔️ 주간 모의투자 리그` 위)을 누르면 채팅방(`#chatModal`)이 열려요. 내 메시지는 오른쪽 · 다른 개미 메시지는 왼쪽 말풍선으로 보이고, 작성자 닉네임 · `Lv.N` · 대표 칭호 `[칭호]` 배지가 표시되며 작성자를 누르면 `🐜 개미 프로필`이 열려요. 입력창 아래 `📷` 버튼으로 사진을 보낼 수 있고(최대 800px JPEG 자동 압축 · 말풍선 사진을 누르면 크게 보기), 엔터로 전송돼요. 채팅방을 열고 있으면 2초마다 새 메시지를 자동으로 불러오고, 닫혀 있으면 15초마다 안 읽은 메시지 개수를 확인해 `💬 실시간 채팅` 옆 숫자 배지(`#drawerChatBadge`, 99+ 표시)를 갱신해요. 채팅방을 한 번 열면 읽음 처리돼 배지가 사라져요. 내 메시지는 내가 지울 수 있고, 관리자 계정(admin3240)은 모든 메시지를 삭제할 수 있어요. 실시간 채팅은 자유게시판 · 📌 공지사항과 완전히 분리돼 있어 게시판에는 보이지 않아요. 모의투자 `📜 주식 거래내역`에서는 종목을 누르면 해당 종목 상세(차트 + 매수/매도 주문 창)로 바로 이동하고, 예약 주문은 `✏️ 수정` 버튼으로 수량 · 주문금액(단가/목표가)을 바꿀 수 있어요.',
    '5-32) v2.1.6 모의투자 주문 체결 가격 수정: 즉시 체결 모드에서는 주문 단가 입력 칸이 현재 시세로 고정(읽기 전용)되고, 입력한 단가와 관계없이 항상 현재 시장가로 모의 체결돼요. 예약 주문(지정가 매수 · 목표가 이상 익절 · 지정가 이하 손절)도 조건가가 아닌 조건을 충족한 시점의 현재 시세로 체결되고, 체결 금액·수수료·수익률도 그 체결가 기준으로 계산돼요. 그래서 현재가 2,000원인 종목을 1,950원에 매수하거나 2,500원에 매도 신청해도 1,950원·2,500원으로 펌핑되지 않고 실제 시세(2,000원)에 체결돼요. 예약 주문 모드에서는 지금처럼 지정가·목표가를 직접 입력할 수 있어요. 장중 백그라운드에서 체결되는 예약 주문도 현재가로 반영돼요.',
    '5-33) v2.1.7 종목 상세 하트 관심종목 버튼: 종목 상세 화면 오른쪽 위 새로고침(⟳) 버튼 바로 왼쪽에 하트 모양 버튼이 있어요. 관심종목에 없는 종목이면 빈 하트로 보이고, 누르면 나의 관심 종목에 바로 추가되며 하트가 빨갛게 채워져요. 이미 관심종목(어느 그룹이든)에 담긴 종목은 빨간 하트로 보이고, 한 번 더 누르면 관심종목에서 빠지며 빈 하트로 돌아와요. 추가·해제는 관심종목 목록, 홈 화면 위젯, 클라우드 저장에 바로 반영돼요. 또한 모의투자 손익 상세 창(`📊 모의투자 손익 상세`)의 보유 종목 줄에도 `보유 N주 · 평단 OOO원 · 투자 …`처럼 현재 평단가가 함께 표시돼요(미국 주식은 `평단 $…`).',
    '5-35) v2.1.9 종목명 클릭 → 종목 상세 이동(앱 전체 적용): 앱 안에서 종목명이 보이는 곳이면 어디든 종목명을 누르면 바로 그 종목의 종목 상세 화면(차트·호가·매수/매도 주문)으로 이동해요. ① 예약 주문 목록(모의투자 화면 `⏳ 예약 주문 (미체결)` · 종목 상세 주문 카드 아래 `이 종목 예약 주문`)과 `✏️ 예약 주문 수정` 창의 종목명 ② `📊 매매 성과 리포트`의 🏆 최고 수익 · ⚠️ 최대 손실 종목, 📋 종목별 상세 성과, 🧾 최근 실현손익 체결 내역의 종목명 ③ `📅 수익률 캘린더` 일별 매매 내역의 종목명 ④ `💧 물타기 계산기` 맨 위 종목명(보유 종목을 고른 경우) ⑤ `🤖 AI 매매 가이드라인` 맨 위 종목명 줄 ⑥ `📰 관심 종목 실시간 뉴스`의 [종목명] 배지(제목·나머지 영역은 기사 열기) ⑦ `💬 자유게시판` 수익인증 카드의 종목명 ⑧ 모의투자 `📊 포트폴리오 비중` 도넛 가운데 최대 비중 종목명. 또한 💼 모의투자 `📊 총 투자 손익률` 카드를 눌러 여는 손익 상세(`#paperDetailModal`)의 각 보유 종목 줄에 지금의 `현재가`(국내 원화 · 미국 달러, 원화 환산 병기 · 시세가 없으면 —)를 평단가·투자금 아래에 함께 표시해요. 누를 수 있는 종목명에는 점선 밑줄이 있고 누르면 금색으로 강조되며, 열려 있던 모달(거래내역·손익 상세·캘린더·리포트·물타기·예약 수정·게시판 등)은 닫히고 시장(국장/미장)이 자동으로 맞춰진 뒤 종목 상세가 열려요. 관심 종목·급등주·급락주·종목 검색·테마 관련주·추천종목·보유 종목(포트폴리오 리스트)·손익 상세·거래내역은 전부터 종목을 누르면 상세로 이동했어요. 공모주 일정·주문 확인 창의 종목명은 공모주(종목 코드 없음)·주문 확인용이라 이동하지 않아요.',
    '5-37) v2.2.1 휴장일 알람 자동 제외: 국장·미장 장 시작/마감 알림(장 시작 10분 전·장 시작·장 마감)이 이제 주말뿐 아니라 국내 증시(KRX)와 미국 증시(NYSE·NASDAQ) 휴장일에는 울리지 않아요. 2026~2028년의 국장 휴장일(신정·설날 연휴와 대체공휴일·삼일절·노동절·어린이날·부처님오신날·제헌절·광복절·추석 연휴·개천절·한글날·성탄절·연말 휴장일·선거일 등)과 미국장 휴장일(New Year\'s Day·MLK Day·Presidents\' Day·Good Friday·Memorial Day·Juneteenth·Independence Day·Labor Day·Thanksgiving·Christmas)을 앱에 내장해서, 휴장일이면 알림을 보내지 않고 다음 실제 거래일로 자동 예약해요. 예를 들어 2027년 1월 1일(신정)에는 국장·미장 알림이 모두 울리지 않고, 국장 다음 알람은 1월 4일(월)로 잡혀요. 정부가 갑자기 지정하는 임시공휴일은 앱 업데이트 전까지 자동으로 빠지지 않아요.',
    '5-36) v2.2.0 분봉 캔들차트 · 선 ↔ 캔들 전환: 종목 상세의 분봉 4종(`1분`·`5분`·`15분`·`60분`) 차트가 이제 캔들차트로 표시돼요(일봉·주봉·월봉과 같은 몸통·꼬리, 양봉 빨강·음봉 파랑). 분봉 탭을 고르면 차트 헤더 오른쪽 `⚙️` 바로 왼쪽에 `📈 캔들` 버튼(`#chartStyleBtn`)이 나타나고, 누르면 `📉 선`으로 바뀌며 종가 라인 + 아래 면적 음영(범례 `1분 종가 라인 (최근 N봉)`)으로 보여 줘요. 다시 누르면 캔들차트로 돌아오고, 고른 방식은 폰에 저장돼 종목을 바꾸거나 앱을 다시 열어도 유지돼요(기본 캔들). 일봉·주봉·월봉에서는 이 버튼이 보이지 않아요. 분봉 캔들차트에서도 십자선 툴팁(시·고·저·종) · 내 평단가선 · 거래 표시 · 하단지표 · 거래량 · 1분봉 3초 자동 갱신 · 핀치 줌이 그대로 동작해요.',
    '5-34) v2.1.8 시간외 상태 배지·주문 단가 문구: 국내 정규장이 끝나고 시간외 단일가가 열려 있는 동안에는 상단 장 상태 배지와 종목 상세 상태가 `장 마감 · 시간외`로 표시돼요(이전에는 시간외 중에도 `장중`으로 잘못 표시됐어요). 정규장이 실제로 열려 있지 않다는 근거(주말 · 정규장 시각 밖 · 정규장 체결 시각이 15:30에 멈춰 있고 시간외 체결 시각이 더 최신 등)가 있을 때만 시간외로 판정하고, 시간외가 끝나면 `장 마감`(주말은 `휴장`)으로 돌아가요. 시간외에도 즉시 모의 매수·매도는 그대로 가능해요. 또 모의투자 주문 화면에서 즉시 체결 모드일 때는 `주문 단가` 옆 문구가 `(현재 시장가)`로 표시되고, 예약 주문 모드에서는 `(희망 매수·매도가)`로 표시돼요(입력칸 접근성 이름도 함께 바뀜).',
    '5-27) v2.1.0 OTA 자동 업데이트(APK 재설치 생략): 새 버전이 나오면 앱을 다시 설치하지 않아도 화면과 기능이 자동으로 업데이트돼요. 앱을 켤 때 새 버전을 확인하고, 내려받아 검증이 끝나면 상단에 `⚡ 새 버전(vX.Y.Z) 준비 완료!` 배너와 `지금 적용` 버튼이 떠요 — `지금 적용`을 누르면 바로 새 화면으로 바뀌고, 누르지 않아도 다음에 앱을 열 때 자동으로 적용돼요. 왼쪽 ☰ 메뉴 `🔄 앱 업데이트 확인`을 눌러도 새 버전을 바로 받아 적용할 수 있어요(앱 자체를 새로 설치해야 하는 업데이트는 기존처럼 `새 버전 vX.Y.Z가 나왔어요!` 창에서 [지금 업데이트]로 설치해요). 관심종목·모의투자 기록·설정·배경음악은 그대로 유지돼요.',
    '5-26) v2.0.10 고난도 업적 조건 상향: 업적 배지 도감 맨 아래 고난도 업적 2종의 조건이 한 단계씩 올라갔어요. 👑 `전설의 개미`는 `누적 실현수익 2억 원 돌파`(누적 실현수익 2억 원 이상), 🔥 `무패의 승부사`는 `매도 거래 20연속 익절 달성`(연속 20회 익절 이상)이에요. 1억 수익 개미·10연승 전설 배지와 겹치지 않도록 상향했어요.',
    '6) 🐜 개미굴 도우미: 헤더 `🔑 AI 설정`에서 Google AI Studio(aistudio.google.com/apikey)에서 발급받은 Gemini API 키를 저장하면 `AI 연결됨`(Gemini AI 모드, 내 모의투자 현황을 알고 답변), 없으면 `내장 모드`(키워드 내장 답변). `AIza...` 키와 `AQ....` 키를 모두 지원하며, 기본 모델은 gemini-3.5-flash-lite 이고, 모델을 찾지 못하면(HTTP 404) AI Studio(generativelanguage)에서 사용 가능한 Gemini 모델(gemini-3.5-flash-lite · gemini-3.5-flash 등)을 목록 조회와 무관하게 차례로 직접 시도하고, 키가 차단(401/403)일 때만 Vertex AI Express 경로로 자동 폴백합니다. 키는 내 폰에만 저장됩니다.',
    '앱 사용법·메뉴 위치·버튼 이름·기능을 물으면 이 매뉴얼을 근거로 정확히 안내하고, 매뉴얼에 없는 내용은 추측하지 마세요.'
  ].join('\n');

  // v1.6.2: 내장 도우미 — 기능·어플·개미굴·사용법·메뉴·테마·카테고리·뉴스·추천 등 질문에 답하는 전체 구조 안내
  var HELPER_GUIDE_TEXT = [
    '🐜 개미굴(v2.2.1) 기능 안내',
    '',
    '■ 상단바',
    '· 맨 왼쪽 `☰` 메뉴 버튼 · 제목 `개미굴` 옆 버전 배지(v2.0.4) · `By KSH`',
    '· 장 상태 배지 — 장중 · 장 시작 전 · 장 마감 · 장 마감 · 시간외(시간외 거래가 열려 있을 때만) · 휴장(주말)',
    '· 오른쪽 `[ 🎶 1/6 ON ]` 배경음악 통합 알약 — 왼쪽 🎶(6곡 목록 · 🔁 6곡 자동 릴레이 · ⏭ 다음 곡) · 오른쪽 `🎵 ON/OFF` 토글 — 기본 ON, 앱 시작 시 자동재생, 6곡 자동 릴레이 기본 ON, 체결·충전·초기화 목소리 알림이 나오면 잠시 볼륨을 줄였다가(덕킹) 복원',
    '· `새로고침` 버튼',
    '',
    '■ 왼쪽 ☰ 메뉴 (순서대로)',
    '① 🇰🇷 국장(한국 주식/KRW)  ② 🇺🇸 미장(미국 주식/USD) (모의투자 시장 버튼은 한국 주식/KOR · 미국 주식/USA)  ③ 🐜 내 개미 정보(Lv.N 배지 · 개미 등급 5단계 & 업적 배지 도감 34종) → 💼 모의투자 → 📅 수익률 캘린더 → 📊 매매 성과 리포트 → 🗓️ 공모주 일정 → 💧 물타기 계산기 → 💸 모의투자 수수료·세금 반영 ON/OFF  → 📌 공지사항(필독 공지 · 운영 안내 · 안 읽은 공지 배지) → 💬 자유게시판 → 💬 실시간 채팅(사진 전송 · 안 읽은 채팅 배지) → ⚔️ 주간 모의투자 리그 → 🏆 수익률 랭킹  ④ 🌙 다크모드 ⑤ 🔔 알림 설정',
    '· 📊 매매 성과 리포트 — 기간(전체/이번 달/최근 7일)·시장(전체/🇰🇷 국내/🇺🇸 미국) 필터, 누적 실현손익, 매도 기준 승률(익절/손절/본전 횟수), 평균 수익 vs 평균 손실, 손익비(Profit Factor), 실현손익 추이 그래프, 최고 수익·최대 손실 종목, 종목별 상세 성과, 최근 실현손익 체결 내역',
    '· 📅 수익률 캘린더 — ◀ YYYY년 M월 ▶ 이동, 월간 실현손익·월간 승률, 7열 달력(일요일 빨강·토요일 파랑, 매도 실현손익이 있는 날은 수익=연한 빨강 배경 +XX만 / 손실=연한 파랑 배경 -XX만), 날짜를 누르면 선택 강조 + 아래에 `M월 D일 (요일) 매매 내역` · 일별 합계 · 그날 거래 목록(종목명 · 매수/매도 · 수량 · 실현손익 · 수익률)',
    '· 🗓️ 공모주 일정 — 공모주 청약·상장 일정 모달. 상단에 `매일 오전 8:00 자동 업데이트 · 확정 정보 기준` + 마지막 업데이트 시각 + `↻ 새로고침`, 섹션 1 `오늘 청약 · 상장`(청약 중 빨강 / 오늘 상장 파랑 배지 · 종목명 · 확정 공모가 · 청약일 · 상장일 · 주관 증권사 · 기관 경쟁률·의무보유 확약, 없으면 `오늘 청약·상장 종목이 없어요`), 섹션 2 `예정 공모주`(종목명 · 확정/희망 공모가 · 청약일 · 주관 증권사 · 기관 경쟁률, 다음 청약일 순). 오늘 청약·상장 종목이 있으면 드로어 버튼 옆에 `오늘 N건` 배지 표시',
    '· 💧 물타기 계산기 — 보유 수량·내 평단가·추가 매수 단가·수량(또는 금액)을 넣으면 예상 새 평단가, 평단가 변화량·%, 본전까지 필요 상승률(기존 → 새), 합산 보유 수량 / 총 투자금을 실시간 계산. 종목 상세 `🐜 모의투자 주문` 헤더의 `💧 물타기 계산`으로 열면 해당 종목이 자동 채워지고 `이 수량(N주)으로 바로 매수 주문하기`로 주문 수량 칸에 자동 입력',
    '· 💸 모의투자 수수료·세금 반영 — 항상 적용(드로어의 ON/OFF 행은 v2.0.8 제거됨). 국내 매수 수수료 0.015% · 매도 수수료 0.015% + 거래세 0.18%(매도 총 0.195%), 미국 매수·매도 각 0.25%(달러 기준 · 원화 환산)를 주문 예상 금액·주문 확인 창·거래내역·실현손익에 반영(기본 OFF = 수수료 0원)',
    '⑤ 🌙 다크모드 ON/OFF — 끄면 화이트(라이트) 테마',
    '⑤ 🔔 알림 설정 — 국장 평일 08:50 · 09:00 · 15:30 (KST) / 미장 미국 동부 평일 09:20 · 09:30 · 16:00 알림 ON/OFF, 알림 목소리 `👩 여자` 핑크 / `👨 남자` 파랑 (누르면 "안녕하세요." 샘플 재생)',
    '· 🔇 알림 설정 행 오른쪽 🔔 을 누르면 전체 음소거(알림 차단) — 빨간 대각선 · 상단바 🔇 표시, 다시 누르면 해제',
    '⑥ 🔄 앱 업데이트 확인 — 새 버전이 나오면 앱을 켤 때 자동으로 확인해요. 앱을 새로 설치해야 하는 업데이트는 `새 버전 vX.Y.Z가 나왔어요!` 창 → [지금 업데이트]로 APK 다운로드(진행률) → 설치 화면이고, 화면·기능만 바뀌는 업데이트(OTA)는 상단 배너 `⚡ 새 버전(vX.Y.Z) 준비 완료! [지금 적용]`을 누르면 바로 적용돼요 · 최신이면 `현재 최신 버전(vX.Y.Z)이에요.` 안내',
    '⑦ 📢 업데이트 공지 — 드로어 `업데이트 공지` 버튼을 누르면 최신 버전 주요 변경사항과 최근 버전 이력(v1.7.4 · v1.7.3 …)을 모달로 표시',
    '⑧ 맨 아래 왼쪽: 안경 쓴 개미 `?` 버튼 → 개미굴 도우미(이 창) · 그 오른쪽 옆 `👑 관리자` 버튼(admin3240 관리자 로그인 시에만 표시) → 관리자 대시보드(접속 중인 회원 · 전체 회원 목록 · 벤/해제 · 임시 비번 초기화)',
    '',
    '■ 시장 화면 (한국/미국 분리)',
    '· 실시간 지수 — 코스피·코스닥 / S&P 500·나스닥·다우존스',
    '· 🔥 오늘의 추천종목 TOP 5 — RSI 70 이상 `과열 주의` · 60 이상 `단기 과열`',
    '· 📰 관심 종목 실시간 뉴스 — 국장/미장 분리, 더보기 · 30초 자동 갱신',
    '· 자동 갱신 주기: 시세·지수 3초 · 보유 종목 손익 5초 · 추천·급등/급락주 15초 · 뉴스 30초 · 상세 화면 현재가·호가·분봉 3초',
    '· 탭 4개: 관심 종목(사용자 카테고리 생성 · 테마 일괄/개별 추가) · 오늘 급등주 · 오늘 급락주 · 종목 검색',
    '· 주목받는 테마 (한국 주식 관심 종목 탭 · 카테고리 아래): 상승 · 하락 · 거래량 TOP 5 테마 — 테마를 누르면 관련주 목록(현재가·등락률) 표시',
    '',
    '■ 종목 상세',
    '· ❤️ 종목 상세 오른쪽 위 새로고침(⟳) 옆 하트 버튼 — 빈 하트면 누르는 즉시 나의 관심 종목에 추가(빨간 하트), 빨간 하트면 누르는 즉시 관심종목에서 해제(빈 하트). 관심종목 목록·홈 화면 위젯·클라우드 저장에 바로 반영',
    '· 차트 탭 `일봉`·`주봉`·`월봉`·`1분`·`5분`·`15분`·`60분` — 한국·미국 모두 분봉 지원(미국은 일봉+분봉). X축·십자선 툴팁에 날짜+시간(`MM/DD HH:MM`), 장 마감·주말에는 최근 거래일 분봉 표시',
    '· 분봉 차트는 기본 캔들차트 — 차트 헤더 `⚙️` 왼쪽 `📈 캔들` 버튼을 누르면 `📉 선` 그래프(종가 라인 + 면적 음영 · 범례 `OO 종가 라인 (최근 N봉)`)로 전환, 다시 누르면 캔들차트로 복귀(선택은 폰에 저장 · 일봉·주봉·월봉에서는 버튼 숨김)',
    '· 내 평단가선 — 모의투자 보유 종목 차트 위 `내 평단 72,500원`·`$185.20` 가로 점선+라벨 배지(⚙️ 차트 설정 → 설정 → 내 평단가선 ON/OFF · 기본 ON)',
    '· 캔들차트 헤더 오른쪽(시세 구분 문구 왼쪽) 작은 `⚙️` 버튼 → `차트 설정` 모달: 상단지표(이동평균·일목균형표·볼린저밴드·매물대분석·엔벨로프·파라볼릭 SAR) · 하단지표(거래량·RSI·MACD·OBV·스토캐스틱·CCI·DMI·윌리엄스 R) · 설정(내 평단가선·구매/판매 표시·거래량 이동평균선·최고가/최저가·로그 스케일·봉 카운트다운·차트하단 컨트롤바), 하단 `초기화`·`확인` · 캔들차트 핀치 줌인·줌아웃, 가로 드래그 이동, 탭·길게 누르기 십자선, 더블탭 기본 보기 리셋',
    '· 캔들차트 아래 호가창 10단계(한국) → 지지선·저항선 → 외국인 매수·매도 비율(한국) → `관리` 배지(관리종목) → `최종 분석 한 줄` 카드 → 맨 밑 `🐜 모의투자 주문` 카드(지정가·수량·금액·비율 버튼·매수/매도)',
    '',
    '· 🤖 AI 매매 가이드라인 — 종목 상세 맨 위 `🤖 AI 매매 가이드라인` 버튼(Gemini API 키 등록 시에만 사용 가능 · 키가 없으면 `🔑 API 키 설정하러 가기`로 도우미 API 키 입력 창 이동) → 현재 추세 요약 · 3개 가격 구간(분할 매수 / 목표 익절 / 손절 기준선) · 핵심 체크 포인트 3가지 · `매수 예약` / `매도 예약` / `알림 설정` 원터치 · `🤖 가이드라인대로 모의투자 자동 세팅`(확인 창에서 수량 조절 후 예약 주문·목표가 알림 일괄 등록)',
    '· 🔔 목표가 알림 — 상한 목표가 / 하한 목표가를 입력하고 `알림 설정`·`알림 해제` (도달 시 상단 배너 + 휴대폰 알림)',
    '',
    '■ 💼 모의투자',
    '· 첫 설치 시 모의투자 자금 0원(시드머니 충전으로 시작 · 원화 지갑, 미국 주식은 환율로 원화 환산)',
    '· 맨 위 국장·미장 통합 `📊 총 투자 손익률` 카드 → 누르면 손익 상세보기 모달',
    '· 📊 포트폴리오 비중 도넛 통합 카드(보유 종목 카드 대체) — 총 평가자산(보유 N종목 + 현금), 국내·미국·현금 비중, SVG 도넛(구멍에 최대 비중 종목명·%), 통합 리스트(색상 점 · 종목명 · 비중 % · N주 · 평단 · 평가액 · 수익률 · ›, 맨 아래 현금 (예수금) 행). 종목 줄을 누르면 해당 종목 상세로 이동, 보유·현금 모두 0원이면 빈 상태 안내',
    '· `📜 주식 거래내역` — 1개월 단위 ◀ ▶ 이동, 매수 평균가 → 매도가 · 실현 손익 · 수익률, 전체/매수/매도 필터',
    '· ⏳ 예약 주문 — 주문 카드의 `예약 주문`: 매수는 지정가 이하로 내려오면 자동 체결, 매도는 `목표가 이상 익절` 또는 `지정가 이하 손절` 조건으로 자동 체결. 미체결 목록은 모의투자 화면 `⏳ 예약 주문 (미체결)` 카드와 주문 카드 아래에서 `취소` 가능',
    '· 주문: 지정가(희망 매수가·매도가)·`현재가` 복귀 · 주문 금액 · 비율 버튼(10% / 25% / 50% / 최대) · `보유 전량` → `매수`/`매도` → 확인 팝업 `확인` 시 체결 → 체결 알림 + 목소리 안내',
    '· 맨 아래 시드머니 충전: 위 줄 마이너스 `-50만` `-100만` `-500만` `-1,000만` → 아래 줄 플러스 `+50만` `+100만` `+500만` `+1,000만` 버튼으로 충전 예정 금액을 누적·감액(마이너스는 0원 미만으로 내려가지 않음)한 뒤 `확인`을 눌러야 반영 · `충전 예정` 액수 옆 `되돌리기` 버튼은 충전 예정 금액만 0원으로 되돌림 · 최대 충전금액은 3천만원 입니다.(누적 충전 원금 기준, 한도 초과 시 충전 불가 · 초기화하면 다시 0원부터 충전 가능)',
    '· `초기화` 버튼: 확인 팝업 `확인` 후 보유종목·거래내역·투자금 0원으로 초기화 + "초기화 완료되었습니다." 알림/음성',
    '· 💸 수수료·세금 반영은 항상 적용돼요 — 국내 0.015%(매도 + 거래세 0.18%) · 미국 0.25%가 수수료에 반영되고, OFF 면 수수료 0원으로 거래',
    '· 💵 미국 주식 화면 상단 지수 바 위 실시간 USD/KRW 환율 배지 — `💵 1달러 = 1,340.2원` + 전일 대비 등락폭·등락률(3초 주기 갱신 · 국내 화면에서는 숨김)',
    '· 💰 종목 상세 `배당 정보` — 배당수익률 · 주당 배당금(미국은 배당락일·배당 지급일 추가), 배당이 없으면 `배당 없음`',
    '',
    '■ 📱 홈 화면 위젯',
    '· 홈 화면에 `개미굴` 위젯 추가(4×2 통합형): 헤더(금색 개미 · `개미굴` · `HH:MM 갱신` · ↻ 새로고침 버튼), 지수 3칸(코스피 · 코스닥 · 나스닥), 내 모의투자(총 평가손익 · 수익률 배지 · 보유 종목 수/물가 환산), 관심종목 최대 3개(종목명 · 현재가 · 등락률 배지)',
    '· 위젯 본문을 누르면 개미굴 앱이 열리고, ↻ 버튼을 누르면 시세를 바로 다시 받아 갱신 · 약 30분마다 자동 갱신',
    '',
    '■ 🐜 개미굴 도우미',
    '· 헤더 `🔑 AI 설정`: Google AI Studio(aistudio.google.com/apikey)에서 발급받은 Gemini API 키를 저장하면 `AI 연결됨`(Gemini AI 모드 · 내 모의투자 현황을 알고 답변), 없으면 `내장 모드`(키워드 내장 답변). `AIza...` 키와 `AQ....` 키를 모두 지원하며, 기본 모델은 gemini-3.5-flash-lite 이고, 모델을 찾지 못하면(HTTP 404) AI Studio(generativelanguage)에서 사용 가능한 Gemini 모델(gemini-3.5-flash-lite · gemini-3.5-flash 등)을 차례로 직접 시도하고, 키가 차단(401/403)일 때만 Vertex AI Express 경로로 자동 폴백합니다. 키는 내 폰에만 저장됩니다.'
  ].join('\n');

  // v1.6.2: Gemini API 키 발급·설정 3단계 안내 (AIza... 키 · AQ.... 키 모두 지원)
  var HELPER_API_KEY_GUIDE = [
    '🔑 Gemini API 키 발급 방법 (3단계)',
    '1. https://aistudio.google.com/apikey 에 접속해 구글 계정으로 로그인하세요.',
    '2. "API 키 만들기 (Create API key)" 버튼을 클릭하세요.',
    '3. 생성된 AIza... 또는 AQ.... 로 시작하는 키를 복사해 개미굴 도우미의 🔑 AI 설정 → 입력칸에 붙여넣고 `저장`을 누르세요.',
    '',
    '키를 저장하면 `AI 연결됨` 상태가 되고 Gemini AI가 내 모의투자 현황을 알고 답해 줘요. `AIza...` 키와 `AQ....` 키를 모두 지원하고, 모델을 찾지 못하면(HTTP 404) 사용 가능한 Gemini 모델을 자동으로 차례로 찾아 답해요. 키는 내 폰에만 저장되고, `삭제`를 누르면 내장 모드로 돌아가요.'
  ].join('\n');

  var helperApiKey = '';          // 마지막으로 읽은 키 (상태 배지·마스킹 표시용)
  var helperKeyBoxOpen = false;   // #helperKeyBox 펼침 상태
  var helperSeq = 0;
  var helperPendingCount = 0;     // "생각 중..." 상태인 Gemini 요청 수

  function normalizeHelperApiKey(v) {
    return String(v == null ? '' : v).replace(/\s+/g, '');
  }

  function getHelperApiKey() {
    var v = null;
    try { v = window.localStorage.getItem(HELPER_KEY_STORAGE); } catch (e) {}
    if ((v === null || typeof v === 'undefined' || v === '') && bridge && typeof bridge.getItem === 'function') {
      try { v = bridge.getItem(HELPER_KEY_STORAGE); } catch (e2) {}
    }
    helperApiKey = normalizeHelperApiKey(v);
    return helperApiKey;
  }

  function loadHelperApiKey() { return getHelperApiKey(); }

  function hasHelperApiKey() { return !!getHelperApiKey(); }

  function maskHelperApiKey(key) {
    var k = normalizeHelperApiKey(key);
    if (!k) return '';
    if (k.length <= 8) return k.slice(0, 2) + '••••';
    return k.slice(0, 4) + '••••••' + k.slice(-4);
  }

  function helperModeLabel() { return getHelperApiKey() ? 'AI 연결됨' : '내장 모드'; }

  function renderHelperKeyUI() {
    var key = getHelperApiKey();
    var has = !!key;
    var badge = document.getElementById('helperModeBadge');
    if (badge) {
      badge.textContent = has ? 'AI 연결됨' : '내장 모드';
      if (badge.classList) {
        if (has) { badge.classList.add('ai'); badge.classList.remove('builtin'); }
        else { badge.classList.remove('ai'); badge.classList.add('builtin'); }
      }
    }
    var saved = document.getElementById('helperKeySaved');
    if (saved) {
      saved.textContent = has ? ('저장된 키: ' + maskHelperApiKey(key)) : '저장된 키 없음 · 내장 모드로 답해요';
    }
    var toggle = document.getElementById('btnHelperKeyToggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', helperKeyBoxOpen ? 'true' : 'false');
      if (toggle.classList) {
        if (has) toggle.classList.add('on'); else toggle.classList.remove('on');
      }
    }
    var box = document.getElementById('helperKeyBox');
    if (box && box.classList) {
      if (helperKeyBoxOpen) box.classList.remove('hidden'); else box.classList.add('hidden');
    }
    return has;
  }

  function setHelperKeyMsg(text, kind) {
    var el = document.getElementById('helperKeyMsg');
    if (!el) return text || '';
    el.textContent = text || '';
    if (el.classList) {
      if (kind === 'ok') { el.classList.add('ok'); el.classList.remove('err'); }
      else if (kind === 'err') { el.classList.add('err'); el.classList.remove('ok'); }
      else { el.classList.remove('ok'); el.classList.remove('err'); }
    }
    return el.textContent;
  }

  function toggleHelperKeyBox(force) {
    var open = (typeof force === 'boolean') ? force : !helperKeyBoxOpen;
    helperKeyBoxOpen = !!open;
    renderHelperKeyUI();
    if (helperKeyBoxOpen) {
      try { var inp = document.getElementById('helperApiKeyInput'); if (inp && inp.focus) inp.focus(); } catch (e) {}
    }
    return helperKeyBoxOpen;
  }

  function isHelperKeyBoxOpen() { return !!helperKeyBoxOpen; }

  // v1.6.2: AIza... 뿐 아니라 AQ.... 로 시작하는 Google API 키도 정상 키로 인정한다 (경고 없이 저장).
  function isAcceptedHelperKey(key) {
    var k = normalizeHelperApiKey(key);
    return /^AIza/.test(k) || /^AQ\./.test(k);
  }

  function saveHelperApiKeyFromInput() {
    var inp = document.getElementById('helperApiKeyInput');
    var key = normalizeHelperApiKey(inp && inp.value != null ? inp.value : '');
    if (!key) {
      setHelperKeyMsg('API 키를 입력해 주세요. (AIza... 또는 AQ.... Gemini API 키)', 'err');
      return false;
    }
    storage.set(HELPER_KEY_STORAGE, key);
    helperApiKey = key;
    helperGeminiRoute = null;   // v1.6.2: 키가 바뀌면 캐시된 엔드포인트/모델 조합을 다시 찾는다
    if (inp) inp.value = '';
    renderHelperKeyUI();
    if (isAcceptedHelperKey(key)) setHelperKeyMsg('✅ 저장했어요. 이제 AI 모드(AI 연결됨)로 답해요.', 'ok');
    else setHelperKeyMsg('저장했어요. 다만 Gemini API 키는 보통 AIza... 또는 AQ.... 로 시작해요. 키를 확인해 보세요.', 'err');
    return true;
  }

  function clearHelperApiKey() {
    helperApiKey = '';
    helperGeminiRoute = null;   // v1.6.2: 키 삭제 시 캐시 초기화
    try { if (window.localStorage && typeof window.localStorage.removeItem === 'function') window.localStorage.removeItem(HELPER_KEY_STORAGE); } catch (e) {}
    try { if (window.localStorage) window.localStorage.setItem(HELPER_KEY_STORAGE, ''); } catch (e2) {}
    try { if (bridge && typeof bridge.setItem === 'function') bridge.setItem(HELPER_KEY_STORAGE, ''); } catch (e3) {}
    var inp = document.getElementById('helperApiKeyInput');
    if (inp) inp.value = '';
    renderHelperKeyUI();
    setHelperKeyMsg('🗑️ 저장된 키를 삭제했어요. 내장 모드로 답해요.', 'ok');
    return true;
  }

  function openHelperKeyUrl() {
    try {
      if (bridge && typeof bridge.openUrl === 'function') { bridge.openUrl(HELPER_KEY_URL); return true; }
    } catch (e) {}
    try { if (typeof window.open === 'function') { window.open(HELPER_KEY_URL, '_blank'); return true; } } catch (e2) {}
    return false;
  }

  /* ---------- 🎤🔊 도우미 음성 대화 (v1.6.1) — 말로 질문(#btnHelperMic) + 답변 소리로 읽기(#btnHelperTts) ---------- */
  var HELPER_TTS_KEY = 'stockchart.helper_tts.v1';   // 🔊 음성 ON/OFF 저장 키 ('on' | 'off', 없으면 기본 ON)
  var helperTtsEnabled = true;

  function normalizeHelperTts(v) {
    if (v === false || v === 0) return false;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'off' || s === '0' || s === 'false' || s === 'no') return false;
    if (s === 'on' || s === '1' || s === 'true' || s === 'yes') return true;
    return true;   // 저장값 없음 → 기본 ON
  }

  function loadHelperTts() {
    var saved = null;
    try { saved = storage.get(HELPER_TTS_KEY); } catch (e) { saved = null; }
    helperTtsEnabled = normalizeHelperTts(saved);
  }

  function renderHelperTtsUi() {
    var btn = document.getElementById('btnHelperTts');
    if (btn) {
      btn.textContent = helperTtsEnabled ? '🔊 음성 ON' : '🔊 음성 OFF';
      btn.setAttribute('aria-pressed', helperTtsEnabled ? 'true' : 'false');
      if (btn.classList) {
        if (helperTtsEnabled) { btn.classList.add('on'); btn.classList.remove('off'); }
        else { btn.classList.remove('on'); btn.classList.add('off'); }
      }
    }
    return helperTtsEnabled;
  }

  function setHelperTtsEnabled(enabled, opts) {
    helperTtsEnabled = !!enabled;
    try { storage.set(HELPER_TTS_KEY, helperTtsEnabled ? 'on' : 'off'); } catch (e) {}
    renderHelperTtsUi();
    if (!helperTtsEnabled) stopHelperSpeech();
    if (!opts || !opts.silent) {
      if (typeof toast === 'function') toast(helperTtsEnabled ? '답변을 소리로 읽어 줄게요. 🔊' : '답변 음성 읽기를 껐어요.');
    }
    return helperTtsEnabled;
  }

  function toggleHelperTts() {
    return setHelperTtsEnabled(!helperTtsEnabled);
  }

  // TTS 로 읽기 좋게 마크다운 기호(*, #, ` 등)를 간단히 정리한다.
  function helperSpeechText(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/```[\s\S]*?```/g, ' ');
    s = s.replace(/[`*#_]+/g, '');
    s = s.replace(/^\s*[-•·]\s*/gm, '');
    s = s.replace(/\s+/g, ' ').trim();
    if (s.length > 1500) s = s.slice(0, 1500) + ' …';
    return s;
  }

  function speakHelper(text) {
    if (!helperTtsEnabled) return false;
    if (globalMute) return false;   // v1.6.4: 🔇 전체 음소거 중에는 도우미 TTS 차단
    var speech = helperSpeechText(text);
    if (!speech) return false;
    try {
      if (window.NativeBridge && typeof window.NativeBridge.speakHelperText === 'function') {
        window.NativeBridge.speakHelperText(speech);
        return true;
      }
    } catch (e) {}
    return false;
  }

  function stopHelperSpeech() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.stopHelperSpeech === 'function') {
        window.NativeBridge.stopHelperSpeech();
        return true;
      }
    } catch (e) {}
    return false;
  }

  function helperVoiceSupported() {
    try { return !!(window.NativeBridge && typeof window.NativeBridge.startHelperVoiceInput === 'function'); } catch (e) { return false; }
  }

  // 🎤 마이크 버튼 → 네이티브 음성 인식 UI(RecognizerIntent) 실행
  function startHelperVoiceInput() {
    stopHelperSpeech();
    if (!helperVoiceSupported()) return false;
    try {
      window.NativeBridge.startHelperVoiceInput();
      return true;
    } catch (e) {
      return false;
    }
  }

  // 네이티브 음성 인식 결과 → 입력창에 넣고 바로 질문 전송
  function onHelperVoiceResult(text) {
    var t = String(text == null ? '' : text).trim();
    if (!t) return '';
    var inp = document.getElementById('helperInput');
    if (inp) inp.value = t;
    if (!helperOpen) openHelper();
    return submitHelperInput();
  }

  function onHelperVoiceError(msg) {
    var m = String(msg == null ? '' : msg).trim() || '음성으로 질문하지 못했어요. 다시 시도해 주세요.';
    try { if (typeof toast === 'function') toast(m); } catch (e) {}
    return m;
  }

  /* ---------- 🔌 v1.6.3: 네이티브 HTTP 브리지 (Gemini CORS/Origin:null 403 해결) ----------
   * Android WebView(file:///android_asset) 의 fetch 는 Origin: null + 커스텀 헤더(x-goog-api-key) 때문에
   * CORS preflight 에 막히거나 403 이 난다. MainActivity 의 NativeBridge.nativeHttpRequest 로
   * Java HttpURLConnection 을 통해 직접 요청하고, 결과는 window.__onNativeHttpResult(reqId, jsonResult) 로 돌아온다.
   *   jsonResult = { status: <HTTP 코드 · 실패 시 -1>, body: "<응답 본문>", error: "<오류 메시지>" }
   * 브리지가 없는 환경(테스트/미리보기)에서는 기존 fetch 로 폴백한다. */
  var pendingNativeHttp = {};
  var nativeHttpSeq = 0;
  var HELPER_HTTP_TIMEOUT_MS = 25000;

  window.__onNativeHttpResult = function (reqId, jsonResult) {
    var p = pendingNativeHttp[reqId];
    if (!p) return;
    delete pendingNativeHttp[reqId];
    if (p.timer) { try { clearTimeout(p.timer); } catch (e) {} }
    var data = jsonResult;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (e) { data = null; }
    }
    if (!data || typeof data !== 'object') {
      p.reject(helperNativeHttpError('네이티브 HTTP 응답을 읽지 못했습니다', 0));
      return;
    }
    var status = Number(data.status);
    if (!isFinite(status)) status = 0;
    var body = (data.body == null) ? '' : String(data.body);
    var errMsg = (data.error == null) ? '' : String(data.error);
    if (status <= 0) {
      p.reject(helperNativeHttpError(errMsg || ('네이티브 HTTP 실패 (status ' + status + ')'), 0));
      return;
    }
    p.resolve({ status: status, body: body, error: errMsg });
  };

  function helperNativeHttpError(message, status) {
    var e = new Error(message || '네이티브 HTTP 오류');
    e.status = Number(status) || 0;
    e.helperKind = '';
    e.helperBody = '';
    e.helperNativeError = String(message == null ? '' : message);
    return e;
  }

  function helperNativeHttpAvailable() {
    try {
      return !!(window.NativeBridge && typeof window.NativeBridge.nativeHttpRequest === 'function');
    } catch (e) { return false; }
  }

  // helperHttpCall(method, url, headers, body):
  //   NativeBridge.nativeHttpRequest 가 있으면 네이티브 브리지(타임아웃 25초)로 요청,
  //   없으면(테스트/미리보기) 기존 fetch 를 사용한다. 결과는 fetch Response 와 같은 { status, ok, text() }.
  function helperHttpCall(method, url, headers, body) {
    var m = String(method == null ? 'GET' : method).toUpperCase();
    if (helperNativeHttpAvailable()) {
      return new Promise(function (resolve, reject) {
        var id = 'nh' + (++nativeHttpSeq);
        var headersJson = '{}';
        try { headersJson = JSON.stringify(headers || {}); } catch (e) { headersJson = '{}'; }
        var payload = (m === 'GET' || m === 'HEAD' || typeof body === 'undefined' || body === null) ? '' : String(body);
        var entry = {
          resolve: resolve,
          reject: reject,
          timer: setTimeout(function () {
            if (pendingNativeHttp[id]) {
              delete pendingNativeHttp[id];
              reject(helperNativeHttpError('요청 시간 초과 (25초)', 0));
            }
          }, HELPER_HTTP_TIMEOUT_MS)
        };
        pendingNativeHttp[id] = entry;
        try {
          window.NativeBridge.nativeHttpRequest(id, m, String(url), headersJson, payload);
        } catch (e) {
          delete pendingNativeHttp[id];
          if (entry.timer) { try { clearTimeout(entry.timer); } catch (e2) {} }
          reject(e);
        }
      }).then(function (r) {
        var status = Number(r && r.status) || 0;
        return {
          status: status,
          ok: status >= 200 && status < 300,
          text: function () { return Promise.resolve(r && r.body != null ? String(r.body) : ''); }
        };
      });
    }
    var fetchFn = null;
    try { fetchFn = (typeof window.fetch === 'function') ? window.fetch : ((typeof fetch === 'function') ? fetch : null); } catch (e0) { fetchFn = null; }
    if (!fetchFn) return Promise.reject(helperNativeHttpError('fetch 를 사용할 수 없습니다', 0));
    var opts = { method: m };
    if (headers) opts.headers = headers;
    if (m !== 'GET' && m !== 'HEAD' && typeof body !== 'undefined' && body !== null) opts.body = body;
    try {
      return Promise.resolve(fetchFn.call(window, url, opts));
    } catch (e) { return Promise.reject(e); }
  }

  /* ---------- 🔑 Gemini API 연동 (v1.6.1 · v1.6.2: AQ. 키 · 404 자동 탐색 · Vertex 폴백 · v1.6.3: 네이티브 HTTP) ---------- */
  // 기본 Gemini 엔드포인트 (v1.6.3: ?key= 쿼리와 x-goog-api-key 헤더를 모두 안전하게 보낸다)
  function helperGeminiUrl(model) {
    var m = model || HELPER_GEMINI_MODEL;
    return HELPER_GEMINI_HOST + '/v1beta/models/' + encodeURIComponent(m) + ':generateContent';
  }

  // v1.6.4: 모델 버전(v1beta | v1)을 지정한 AI Studio 엔드포인트 — 404 시 v1 도 시도한다
  function helperGeminiVersionUrl(model, version) {
    var m = model || HELPER_GEMINI_MODEL;
    if (version === 'v1') return HELPER_GEMINI_HOST + '/v1/models/' + encodeURIComponent(m) + ':generateContent';
    return HELPER_GEMINI_HOST + '/v1beta/models/' + encodeURIComponent(m) + ':generateContent';
  }

  // v1.6.2: 사용 가능한 Gemini 모델 목록 (GET · ?key=)
  function helperGeminiModelsUrl(apiKey) {
    return HELPER_GEMINI_HOST + '/v1beta/models?key=' + encodeURIComponent(apiKey);
  }

  // v1.6.2 · v1.6.3: Vertex AI Express 엔드포인트 (?key= · AQ. 키 폴백 · v1 / v1beta1)
  function helperVertexUrl(model, apiKey, version) {
    var m = model || HELPER_VERTEX_MODEL_ORDER[0];
    if (version === 'v1beta1') {
      return HELPER_VERTEX_HOST + '/v1beta1/publishers/google/models/' + encodeURIComponent(m) + ':generateContent?key=' + encodeURIComponent(apiKey);
    }
    return HELPER_VERTEX_HOST + '/v1/publishers/google/models/' + encodeURIComponent(m) + ':generateContent?key=' + encodeURIComponent(apiKey);
  }

  // v1.6.2 · v1.6.3: Google 응답의 error.message 요약 (오류 안내에 함께 보여 준다)
  //   JSON 이 아닌 응답(HTML 오류 페이지·평문)이나 조금 다른 모양의 JSON 이어도 본문이 있으면 요약을 보여 준다.
  function helperGeminiErrorSummary(body) {
    var s = String(body == null ? '' : body);
    if (!s) return '';
    function clean(v) {
      return String(v == null ? '' : v).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').slice(0, 180);
    }
    try {
      var j = JSON.parse(s);
      if (j && typeof j === 'object') {
        var e = j.error;
        if (e && typeof e === 'object') {
          var m = e.message || e.status || e.details || e.code;
          if (m && typeof m === 'object') { try { m = JSON.stringify(m); } catch (e2) {} }
          if (m !== null && typeof m !== 'undefined' && String(m) !== '') return clean(m);
        } else if (typeof e === 'string' && e) {
          return clean(e);
        }
        if (typeof j.message === 'string' && j.message) return clean(j.message);
      }
    } catch (e) {}
    var plain = s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (plain) return plain.slice(0, 180);
    return '';
  }

  // v1.6.3: HTTP 오류 말풍선에 붙는 '📄 Gemini 응답: …' 줄 — 실제 Google 응답 요약이 있으면 반드시 표시한다.
  function helperGeminiErrorMsg(body) {
    var summary = helperGeminiErrorSummary(body);
    return summary ? ('\n📄 Gemini 응답: ' + summary) : '';
  }

  // v1.6.4: AI Studio · Vertex 오류를 함께 보여 주는 '📄 Gemini 응답' 줄 — `[AI Studio] … / [Vertex] …`
  //   (401/403 으로 둘 다 실패했을 때 Vertex 오류가 원래 AI Studio 오류를 덮어쓰지 않게 한다)
  function helperGeminiErrorDetail(err) {
    var aiBody = (err && err.helperAiBody != null) ? err.helperAiBody : (err && err.helperBody);
    var aiSum = helperGeminiErrorSummary(aiBody);
    var vSum = helperGeminiErrorSummary(err && err.helperVertexBody);
    if (vSum) {
      var parts = [];
      if (aiSum) parts.push('[AI Studio] ' + aiSum);
      parts.push('[Vertex] ' + vSum);
      return '\n📄 Gemini 응답: ' + parts.join(' / ');
    }
    return helperGeminiErrorMsg(aiBody);
  }

  // v1.6.2 · v1.6.5: 404 또는 '모델 미지원' 오류인지 판별 (`no longer available to new users` 포함)
  function helperIsModelUnsupported(err) {
    var status = Number((err && err.status) || 0);
    if (status === 404) return true;
    if (status !== 400) return false;
    var msg = helperGeminiErrorSummary(err && err.helperBody) + ' ' + String((err && err.helperBody) || '');
    return /not\s*found|not\s*supported|unsupported|does\s*not\s*support|not\s*available|no\s+longer\s+available|unknown\s*model/i.test(msg);
  }

  // v1.6.2 · v1.6.4: /v1beta/models?key= 응답에서 generateContent 를 지원하는 모든 Gemini 모델을 고른다
  //   우선순위: HELPER_GEMINI_MODEL_ORDER (gemini-3.5-flash-lite → gemini-3.5-flash → gemini-3-flash-preview → gemini-2.5-flash → gemini-2.0-flash → gemini-flash-latest) → 나머지 gemini-* (목록 순)
  function helperPickGeminiModels(payload) {
    var json = payload;
    try { if (typeof json === 'string') json = JSON.parse(json); } catch (e) { return []; }
    // /v1beta/models 응답({ models: [...] }) 또는 모델 배열 자체를 받는다.
    var list = (json && json.models) ? json.models : (Object.prototype.toString.call(json) === '[object Array]' ? json : null);
    if (!list || !list.length) return [];
    var names = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || !m.name) continue;
      var methods = m.supportedGenerationMethods;
      var canGenerate = false;
      if (methods && methods.length) {
        for (var k = 0; k < methods.length; k++) {
          if (String(methods[k]) === 'generateContent') { canGenerate = true; break; }
        }
      }
      if (!canGenerate) continue;
      var nm = String(m.name).replace(/^models\//, '').trim();
      if (!/^gemini/i.test(nm)) continue;
      if (names.indexOf(nm) < 0) names.push(nm);
    }
    var out = [];
    for (var j = 0; j < HELPER_GEMINI_MODEL_ORDER.length; j++) {
      if (names.indexOf(HELPER_GEMINI_MODEL_ORDER[j]) >= 0) out.push(HELPER_GEMINI_MODEL_ORDER[j]);
    }
    for (var n = 0; n < names.length; n++) {
      if (out.indexOf(names[n]) < 0) out.push(names[n]);
    }
    return out;
  }

  // v1.6.2: 목록에서 첫 번째 우선순위 모델 (없으면 빈 문자열)
  function helperPickGeminiModel(payload) {
    var picked = helperPickGeminiModels(payload);
    return picked.length ? picked[0] : '';
  }

  // v1.6.2 · v1.6.3: POST 1회 — 네이티브 HTTP 브리지(또는 fetch)로 요청. 성공하면 답변 텍스트, 실패하면 status·helperBody 를 담은 Error 로 reject
  function helperGeminiPostAnswer(fetchFn, url, apiKey, payload, useHeader, stage) {
    var headers = { 'Content-Type': 'application/json' };
    if (useHeader) headers['x-goog-api-key'] = apiKey;
    var reqUrl = String(url == null ? '' : url);
    // v1.6.3: generativelanguage 요청은 ?key=<encodeURIComponent(apiKey)> 쿼리도 함께 보낸다 (이미 ?key= 가 있으면 유지)
    if (useHeader && apiKey && reqUrl.indexOf('?key=') < 0 && reqUrl.indexOf('&key=') < 0) {
      reqUrl += (reqUrl.indexOf('?') < 0 ? '?' : '&') + 'key=' + encodeURIComponent(apiKey);
    }
    var p;
    try {
      p = helperHttpCall('POST', reqUrl, headers, JSON.stringify(payload));
    } catch (e) { return Promise.reject(e); }
    return Promise.resolve(p).then(function (res) {
      var status = (res && typeof res.status === 'number') ? res.status : 0;
      var failed = !res || (res.ok === false) || (status >= 400);
      if (failed) {
        return helperReadResponseText(res).then(function (t) {
          var err = helperHttpError(status, t);
          err.helperStage = stage || '';
          throw err;
        }, function () {
          var err2 = helperHttpError(status, '');
          err2.helperStage = stage || '';
          throw err2;
        });
      }
      return helperReadResponseText(res).then(function (txt) {
        var answer = helperGeminiAnswerText(txt);
        if (!answer) {
          var e2 = new Error('Gemini 응답에 답변이 없습니다');
          e2.helperKind = 'parse';
          e2.helperStage = stage || '';
          throw e2;
        }
        return answer;
      });
    });
  }

  // v1.6.2 · v1.6.3: GET (모델 목록 조회) — 네이티브 HTTP 브리지(또는 fetch)로 요청, 성공하면 응답 텍스트
  function helperGeminiGetText(fetchFn, url, stage) {
    var p;
    try { p = helperHttpCall('GET', url, null, null); }
    catch (e) { return Promise.reject(e); }
    return Promise.resolve(p).then(function (res) {
      var status = (res && typeof res.status === 'number') ? res.status : 0;
      var failed = !res || (res.ok === false) || (status >= 400);
      if (failed) {
        return helperReadResponseText(res).then(function (t) {
          var err = helperHttpError(status, t);
          err.helperStage = stage || '';
          throw err;
        }, function () {
          var err2 = helperHttpError(status, '');
          err2.helperStage = stage || '';
          throw err2;
        });
      }
      return helperReadResponseText(res);
    });
  }

  // v1.6.2 · v1.6.3: 캐시된 엔드포인트/모델로 바로 호출
  function helperGeminiRunRoute(fetchFn, route, apiKey, payload) {
    if (route && route.kind === 'vertex') {
      return helperGeminiPostAnswer(fetchFn, helperVertexUrl(route.model, apiKey, route.version), apiKey, payload, false, 'vertex');
    }
    return helperGeminiPostAnswer(fetchFn, helperGeminiVersionUrl(route && route.model, route && route.version), apiKey, payload, true, 'google');
  }

  // v1.6.2: Gemini 호출 — 성공한 엔드포인트/모델 조합을 helperGeminiRoute 에 캐시해 다음 질문부터 바로 호출한다.
  function helperGeminiAsk(fetchFn, apiKey, payload) {
    if (helperGeminiRoute) {
      return helperGeminiRunRoute(fetchFn, helperGeminiRoute, apiKey, payload).then(
        function (answer) { return answer; },
        function (err) {
          if (helperIsModelUnsupported(err)) {
            helperGeminiRoute = null;
            return helperGeminiDiscover(fetchFn, apiKey, payload);
          }
          throw err;
        });
    }
    return helperGeminiDiscover(fetchFn, apiKey, payload);
  }

  // v1.6.4: 404(모델 없음/미지원) → ① GET /v1beta/models?key= 로 가용 모델 목록을 가져와 보고,
  //   ② 목록 조회가 실패(403 등)하거나 비어/쓸 모델이 없어도 절대 포기하지 않고
  //   HELPER_GEMINI_FALLBACK_MODELS 를 v1beta(필요 시 v1)에서 순서대로 :generateContent 로 직접 호출한다.
  //   (이미 시도한 기본 모델 HELPER_GEMINI_MODEL 은 중복 제외)
  function helperGeminiListAndRetry(fetchFn, apiKey, payload) {
    return helperGeminiGetText(fetchFn, helperGeminiModelsUrl(apiKey), 'models').then(
      function (listText) {
        return helperGeminiDirectFallback(fetchFn, apiKey, payload, helperPickGeminiModels(listText), null);
      },
      function () {
        // 목록 조회 실패(403·404·네트워크 등)해도 포기하지 않고 AI Studio 폴백 모델들을 직접 시도한다
        return helperGeminiDirectFallback(fetchFn, apiKey, payload, [], null);
      });
  }

  // v1.6.4 · v1.6.5: AI Studio(generativelanguage) 직접 모델 폴백 — 후보(목록 우선 + HELPER_GEMINI_FALLBACK_MODELS)를
  //   v1beta 전체 → v1 전체 순서로 :generateContent 호출. 모델 미지원(404/400 · `no longer available to new users` 포함)이면
  //   다음 후보로 계속 넘어가고, 401/403(키 차단 등)처럼 다른 오류가 나면 즉시 중단해 상위에서 Vertex 폴백으로 넘긴다.
  function helperGeminiDirectFallback(fetchFn, apiKey, payload, listModels, firstErr) {
    var candidates = [];
    function addModel(m) {
      var nm = String(m == null ? '' : m).replace(/^models\//, '').trim();
      if (!nm) return;
      if (nm === HELPER_GEMINI_MODEL) return;   // 이미 시도한 기본 모델(gemini-3.5-flash-lite)은 중복 제외
      if (candidates.indexOf(nm) >= 0) return;
      candidates.push(nm);
    }
    var fromList = listModels || [];
    for (var i = 0; i < fromList.length; i++) addModel(fromList[i]);
    for (var j = 0; j < HELPER_GEMINI_FALLBACK_MODELS.length; j++) addModel(HELPER_GEMINI_FALLBACK_MODELS[j]);
    if (!candidates.length) return Promise.reject(firstErr || helperHttpError(404, ''));
    var versions = ['v1beta', 'v1'];
    var idx = 0;
    var total = candidates.length * versions.length;
    var lastErr = firstErr || null;
    function next() {
      if (idx >= total) throw (lastErr || helperHttpError(404, ''));
      var model = candidates[idx % candidates.length];
      var ver = versions[Math.floor(idx / candidates.length)];
      idx++;
      return helperGeminiPostAnswer(fetchFn, helperGeminiVersionUrl(model, ver), apiKey, payload, true, 'google').then(
        function (answer) {
          helperGeminiRoute = (ver === 'v1beta') ? { kind: 'google', model: model } : { kind: 'google', model: model, version: ver };
          return answer;
        },
        function (err) {
          lastErr = err || lastErr;
          if (helperIsModelUnsupported(err)) return next();
          throw err;
        });
    }
    return Promise.resolve().then(next);
  }

  // v1.6.2 · v1.6.4 · v1.6.5: ① generativelanguage v1beta HELPER_GEMINI_MODEL (gemini-3.5-flash-lite) (x-goog-api-key 헤더 + ?key=)
  //   → ② 404(모델 없음/미지원)면 GET /v1beta/models?key= + HELPER_GEMINI_FALLBACK_MODELS 직접 호출(AI Studio)
  //   → ③ 401/403(API_KEY_SERVICE_BLOCKED 등)일 때만 Vertex AI Express 폴백 (404 만으로는 Vertex 로 넘어가지 않는다)
  function helperGeminiDiscover(fetchFn, apiKey, payload) {
    var primary = HELPER_GEMINI_MODEL;
    return helperGeminiPostAnswer(fetchFn, helperGeminiUrl(primary), apiKey, payload, true, 'google').then(
      function (answer) {
        helperGeminiRoute = { kind: 'google', model: primary };
        return answer;
      },
      function (err1) {
        var status1 = Number((err1 && err1.status) || 0);
        if (helperIsModelUnsupported(err1)) {
          return helperGeminiListAndRetry(fetchFn, apiKey, payload).then(
            null,
            function (err2) { return helperGeminiAfterDirectFallback(fetchFn, apiKey, payload, err1, err2); });
        }
        if (status1 === 401 || status1 === 403) {
          return helperVertexFallback(fetchFn, apiKey, payload, err1, err1);
        }
        throw err1;
      });
  }

  // v1.6.4: AI Studio 직접 폴백까지 실패했을 때 — 마지막 오류가 401/403 일 때만 Vertex 폴백을 시도하고,
  //   404(모델 없음)면 Vertex 로 넘어가지 않고 원래 AI Studio 오류를 그대로 보여 준다.
  function helperGeminiAfterDirectFallback(fetchFn, apiKey, payload, firstErr, lastErr) {
    var status = Number((lastErr && lastErr.status) || 0);
    if (status === 401 || status === 403) {
      return helperVertexFallback(fetchFn, apiKey, payload, lastErr, lastErr);
    }
    var e = helperHttpError(status || 404, (lastErr && lastErr.helperBody) || (firstErr && firstErr.helperBody) || '');
    if (lastErr && lastErr.helperNativeError) e.helperNativeError = lastErr.helperNativeError;
    else if (firstErr && firstErr.helperNativeError) e.helperNativeError = firstErr.helperNativeError;
    throw e;
  }

  // v1.6.4: Vertex 폴백도 실패하면 Vertex 오류가 원래 AI Studio 오류를 덮어쓰지 않게 둘 다 보관한 Error 를 만든다
  function helperVertexCombinedError(aiErr, vertexErr) {
    var aiStatus = Number((aiErr && aiErr.status) || 0);
    var vStatus = Number((vertexErr && vertexErr.status) || 0);
    var e = helperHttpError(aiStatus || vStatus || 404, (aiErr && aiErr.helperBody) || '');
    e.helperStage = 'vertex';
    e.helperAiBody = (aiErr && aiErr.helperBody) || '';
    e.helperAiStatus = aiStatus;
    e.helperVertexBody = (vertexErr && vertexErr.helperBody) || '';
    e.helperVertexStatus = vStatus;
    if (!e.helperBody && e.helperVertexBody) e.helperBody = e.helperVertexBody;
    return e;
  }

  // v1.6.2 · v1.6.3 · v1.6.4: Vertex AI Express 폴백 — v1 (gemini-2.5-flash → gemini-flash-latest) 우선,
  //   모델이 모두 없으면(404/미지원) v1beta1 경로로 한 번 더 시도한다 (contents 에 role 포함).
  //   실패하면 원래 AI Studio 오류(firstErr)를 보존한 채 Vertex 오류와 함께 던진다.
  function helperVertexFallback(fetchFn, apiKey, payload, firstErr, lastErr) {
    var models = HELPER_VERTEX_MODEL_ORDER.slice();
    var versions = ['v1', 'v1beta1'];
    var idx = 0;
    var total = models.length * versions.length;
    var aiErr = firstErr || lastErr || null;
    var bestVertexErr = null;
    function next() {
      if (idx >= total) throw helperVertexCombinedError(aiErr, bestVertexErr);
      var model = models[idx % models.length];
      var ver = versions[Math.floor(idx / models.length)];
      idx++;
      return helperGeminiPostAnswer(fetchFn, helperVertexUrl(model, apiKey, ver), apiKey, payload, false, 'vertex').then(
        function (answer) {
          helperGeminiRoute = (ver === 'v1') ? { kind: 'vertex', model: model } : { kind: 'vertex', model: model, version: ver };
          return answer;
        },
        function (err) {
          if (err && (err.helperBody || !bestVertexErr)) bestVertexErr = err;
          if (helperIsModelUnsupported(err)) return next();
          throw helperVertexCombinedError(aiErr, bestVertexErr);
        });
    }
    return Promise.resolve().then(next);
  }

  function helperGeminiSystemInstruction() {
    return HELPER_GEMINI_SYSTEM + '\n\n' + HELPER_APP_MANUAL + '\n\n[현재 사용자의 실시간 모의투자 현황]\n' + helperPaperSummaryText();
  }

  // 최근 도우미 대화 기록(최대 6턴 = 12개 메시지) + 이번 질문을 Gemini contents 형식으로 만든다.
  function helperGeminiContents(logBefore, question) {
    var msgs = [];
    for (var i = 0; i < logBefore.length; i++) {
      var m = logBefore[i];
      if (!m || !m.text) continue;
      var text = String(m.text);
      if (text === HELPER_THINKING_TEXT) continue;
      msgs.push({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: text }] });
    }
    var maxMsgs = HELPER_TURNS_MAX * 2;
    if (msgs.length > maxMsgs) msgs = msgs.slice(-maxMsgs);
    // contents 의 첫 메시지는 user 여야 하므로 앞쪽 model(환영 인사 등)은 뺀다.
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    // 연속된 같은 role 은 합쳐 user ↔ model 이 번갈아 가도록 만든다.
    var out = [];
    for (var j = 0; j < msgs.length; j++) {
      var cur = msgs[j];
      var prev = out.length ? out[out.length - 1] : null;
      if (prev && prev.role === cur.role) prev.parts[0].text += '\n' + cur.parts[0].text;
      else out.push(cur);
    }
    var qMsg = { role: 'user', parts: [{ text: String(question == null ? '' : question) }] };
    var last = out.length ? out[out.length - 1] : null;
    if (last && last.role === 'user') last.parts[0].text += '\n' + qMsg.parts[0].text;
    else out.push(qMsg);
    return out;
  }

  function helperGeminiPayload(logBefore, question) {
    return {
      systemInstruction: { parts: [{ text: helperGeminiSystemInstruction() }] },
      contents: helperGeminiContents(logBefore, question),
      generationConfig: { temperature: 0.7, maxOutputTokens: 1200 }
    };
  }

  function helperGeminiAnswerText(payload) {
    var json = payload;
    try { if (typeof json === 'string') json = JSON.parse(json); } catch (e) { return ''; }
    try {
      var cand = json && json.candidates && json.candidates[0];
      var parts = cand && cand.content && cand.content.parts;
      if (parts && parts.length) {
        var txt = '';
        for (var i = 0; i < parts.length; i++) {
          if (parts[i] && typeof parts[i].text === 'string') txt += parts[i].text;
        }
        txt = txt.replace(/^\s+|\s+$/g, '');
        if (txt) return txt;
      }
      if (cand && cand.finishReason === 'SAFETY') {
        return '⚠️ Gemini가 이 질문은 안전 정책상 답하기 어렵다고 했어요. 다른 질문으로 다시 물어봐 주세요.';
      }
    } catch (e2) {}
    return '';
  }

  function helperHttpError(status, body) {
    var err = new Error('HTTP ' + status);
    err.status = Number(status) || 0;
    // v1.6.3: 오류 본문은 error.message JSON 파싱이 깨지지 않도록 넉넉히 보관(표시는 180자로 요약)
    err.helperBody = String(body == null ? '' : body).slice(0, 4000);
    return err;
  }

  function helperReadResponseText(res) {
    try {
      if (res && typeof res.text === 'function') return Promise.resolve(res.text());
      if (res && typeof res.json === 'function') return Promise.resolve(res.json()).then(function (j) { return JSON.stringify(j); });
    } catch (e) { return Promise.reject(e); }
    return Promise.resolve('');
  }

  function helperBuiltinAnswerFor(q) {
    try {
      var a = helperAnswerFor(q);
      if (a && a !== HELPER_FALLBACK) return a;
    } catch (e) {}
    return '';
  }

  function helperGeminiErrorText(err, q) {
    var status = 0;
    try { status = (err && err.status) ? Number(err.status) : 0; } catch (e) {}
    var kind = (err && err.helperKind) ? String(err.helperKind) : '';
    var summary = helperGeminiErrorSummary(err && err.helperBody);   // v1.6.2: 실제 Google 응답 error.message 요약
    var detail = helperGeminiErrorMsg(err && err.helperBody);   // v1.6.3: 📄 Gemini 응답 줄 — 모든 HTTP 오류 말풍선에 실제 응답 요약을 표시
    if (err && err.helperVertexBody) detail = helperGeminiErrorDetail(err);   // v1.6.4: [AI Studio] … / [Vertex] … 함께 표시
    if (!detail && err && err.helperNativeError) detail = '\n📄 Gemini 응답: ' + String(err.helperNativeError).slice(0, 180);
    var head;
    if (status === 400 || status === 401 || status === 403) {
      head = '🔑 Gemini API 키가 올바르지 않은 것 같아요 (HTTP ' + status + ').\n🔑 AI 설정에서 키를 다시 확인해 주세요.';
    } else if (status === 404) {
      head = '⚠️ Gemini 모델을 찾지 못했어요 (HTTP 404).\nAI Studio 사용 가능한 모델을 모두 시도했지만 답을 받지 못했어요. 잠시 후 다시 시도해 주세요.';
    } else if (status === 429) {
      head = '⏳ Gemini 요청 한도를 넘었어요 (HTTP 429). 잠시 후 다시 시도해 주세요.';
    } else if (status >= 500) {
      head = '⚠️ Gemini 서버에 일시적인 문제가 있어요 (HTTP ' + status + '). 잠시 후 다시 시도해 주세요.';
    } else if (status) {
      head = '⚠️ Gemini 요청에 실패했어요 (HTTP ' + status + '). 잠시 후 다시 시도해 주세요.';
    } else if (kind === 'parse') {
      head = '⚠️ Gemini 응답에서 답변을 찾지 못했어요. 잠시 후 다시 시도해 주세요.';
    } else if (kind === 'nofetch') {
      head = '⚠️ 이 환경에서는 Gemini API를 호출할 수 없어요.';
    } else {
      head = '📡 네트워크 오류로 Gemini에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.';
    }
    if (!detail && summary) detail = '\n📄 Gemini 응답: ' + summary;
    var builtin = helperBuiltinAnswerFor(q);
    if (builtin) return head + detail + '\n\n🐜 대신 개미굴 내장 도우미가 답해 드릴게요:\n' + builtin;
    return head + detail + '\n\n🔑 AI 설정 › `삭제`를 누르면 내장 모드로 돌아가요.';
  }

  function helperEscape(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isHelperOpen() { return !!helperOpen; }

  function renderHelperMessages() {
    var box = document.getElementById('helperMessages');
    if (!box) return;
    var html = '';
    for (var i = 0; i < helperLog.length; i++) {
      var m = helperLog[i];
      var role = m.role === 'user' ? 'user' : 'assistant';
      html += '<div class="helper-msg ' + role + '"><div class="helper-bubble">' + helperEscape(m.text) + '</div></div>';
    }
    box.innerHTML = html;
  }

  function scrollHelperMessages() {
    try {
      var box = document.getElementById('helperMessages');
      if (box) box.scrollTop = 1000000;
    } catch (e) {}
  }

  function pushHelperMessage(role, text) {
    var msg = { role: role === 'user' ? 'user' : 'assistant', text: String(text == null ? '' : text) };
    helperLog.push(msg);
    if (helperLog.length > 60) helperLog = helperLog.slice(-60);
    renderHelperMessages();
    return msg;
  }

  function openHelper() {
    closeDrawer();
    helperOpen = true;
    var modal = document.getElementById('helperModal');
    if (modal) modal.classList.remove('hidden');
    if (!helperLog.length) helperLog.push({ role: 'assistant', text: HELPER_WELCOME });
    renderHelperKeyUI();
    renderHelperTtsUi();
    renderHelperMessages();
    try { var inp = document.getElementById('helperInput'); if (inp && inp.focus) inp.focus(); } catch (e) {}
  }

  function closeHelper() {
    helperOpen = false;
    stopHelperSpeech();   // v1.6.1: 모달을 닫으면 읽던 답변 음성도 멈춘다
    var modal = document.getElementById('helperModal');
    if (modal) modal.classList.add('hidden');
  }

  // 현재 모의투자 저장값(현금 · 보유 종목 수 · 총 평가손익 · 실현 손익) 요약 응답
  function helperPaperSummaryText() {
    var s = paperTotalSummary();
    var h = paperHistorySummary();
    var cash = Number(paper.cash) || 0;
    var lines = [];
    lines.push('💼 내 모의투자 요약');
    lines.push('· 보유 현금: ' + fmtNum(Math.round(cash)) + '원');
    if (s.count) {
      lines.push('· 보유 종목: ' + s.count + '종목 (투자금 ' + fmtNum(Math.round(s.cost)) + '원 · 평가금 ' + fmtNum(Math.round(s.val)) + '원)');
      lines.push('· 총 평가손익: ' + fmtPaperPl(s.diff, s.pct));
      var names = [];
      for (var i = 0; i < paper.holdings.length && i < 3; i++) {
        var hd = paper.holdings[i];
        names.push(hd.name + ' ' + fmtNum(hd.qty) + '주');
      }
      if (names.length) {
        lines.push('· 보유: ' + names.join(', ') + (paper.holdings.length > 3 ? ' 외 ' + (paper.holdings.length - 3) + '종목' : ''));
      }
    } else {
      lines.push('· 보유 종목: 없음 (총 평가손익 0원)');
    }
    lines.push('· 누적 실현 손익: ' + fmtPaperSignedWon(h.realized) +
      (h.sellCount ? ' (매도 ' + h.sellCount + '건 · 수익 ' + h.winCount + ' / 손실 ' + h.loseCount + ')' : ' (매도 내역 없음)'));
    lines.push('· 총 자산: ' + fmtNum(Math.round(cash + s.val)) + '원 (현금 + 평가금)');
    return lines.join('\n');
  }

  // 질문 문장에서 키워드를 인식해 답변 문장을 돌려준다.
  function helperAnswerFor(question) {
    var q = String(question == null ? '' : question).trim();
    var s = q.toLowerCase();
    if (!s) return HELPER_FALLBACK;
    // 0) 🔑 Gemini API 키 발급·설정 3단계 안내 (v1.6.1) — api · 키 · gemini · 제미나이
    if (/api|gemini|제미나이|제미니|aistudio/.test(s) || (/키/.test(s) && !/키워드/.test(s))) {
      return HELPER_API_KEY_GUIDE;
    }
    // 0-2) 🐜 개미굴 전체 기능·메뉴·사용법 안내 (v1.6.1)
    if (/기능|사용법|메뉴|어플|어플리케이션|애플리케이션|개미굴|어떤\s*(앱|기능)|뭐\s*하는\s*앱|전체\s*구성/.test(s)) {
      return HELPER_GUIDE_TEXT;
    }
    // 1) 내 모의투자 요약 · 수익/보유/잔고 → 실제 저장값으로 계산
    if (/모의투자|요약|수익|손익|보유|잔고|평가|자산|현금|실현/.test(s)) {
      return helperPaperSummaryText();
    }
    if (/rsi|과열|과매수|과매도|상대강도/.test(s)) {
      return '📈 RSI(상대강도지수)는 최근 14일 동안 오른 날과 내린 날의 힘을 0~100으로 나타낸 지표예요.\n· 70 이상: 과열 주의 (과매수) — 너무 빨리 올라 조정이 올 수 있어요\n· 60~70: 단기 과열\n· 30 이하: 과매도 — 반등을 노려볼 수 있어요\n개미굴의 🔥 오늘의 추천종목 TOP 5는 RSI 70 이상이면 `과열 주의`, 60 이상이면 `단기 과열` 라벨을 붙이고, 추천 이유 끝에 `· RSI NN` 처럼 값을 보여 줘요.';
    }
    if (/지지|저항|목표가|손절/.test(s)) {
      return '📊 지지선은 가격이 떨어질 때 지지받는 바닥, 저항선은 올라갈 때 막히는 천장이에요.\n개미굴은 최근 일봉의 고점·저점과 이동평균 등을 종합해 지지·저항선을 자동으로 계산해 종목 상세 차트 아래에 표시하고, `최종 분석 한 줄`에서 1차 목표·손절 참고 가격을 같이 보여 줘요.\n지지선 근처에서는 반등을, 저항선 근처에서는 조정을 염두에 두고 보시면 돼요.';
    }
    if (/거래내역|거래 내역|내역|초기화|리셋/.test(s)) {
      return '📜 거래내역: 왼쪽 ☰ 메뉴 › 💼 모의투자 화면 맨 위 `📜 주식 거래내역` 카드를 누르면 상세보기 모달이 열려요. `◀ ▶` 로 1개월씩 넘겨 보고, `전체 / 매수 / 매도` 필터로 골라 볼 수 있어요.\n초기화: 모의투자 맨 아래 시드머니 영역의 `초기화` 버튼을 누르면 확인 팝업이 뜨고, `확인`을 누르면 보유 종목·거래내역·현금·원금이 모두 0원으로 초기화돼요. `취소`·배경 탭·뒤로가기는 아무것도 바꾸지 않아요.';
    }
    if (/bgm|배경음|노래|음악|목소리|여자|남자|민지/.test(s)) {
      return '🎵 배경음악: 상단바 제목 옆 `[ 🎶 1/6 ON ]` 통합 알약에서 오른쪽 `🎵 ON/OFF` 버튼을 누르면 바로 켜고 끌 수 있어요(기본 ON · 설정은 저장돼요). 왼쪽 `🎶` 버튼을 누르면 6곡 목록이 열려 곡을 고르거나 `🔁 6곡 자동 릴레이` · `⏭ 다음 곡`을 쓸 수 있어요(곡을 누르면 바로 그 곡으로 바뀌어 재생).\n🔔 알림 목소리: 왼쪽 ☰ 메뉴 `🔔 알림 설정` 안의 `알림 목소리`에서 `👩 여자` / `👨 남자` 를 고를 수 있고, 누를 때마다 "안녕하세요." 샘플이 바로 들려요. 체결·충전·초기화 알림도 선택한 목소리로 읽어 줘요.';
    }
    if (/호가|잔량|매물|orderbook/.test(s)) {
      return '📚 호가는 현재 사려는 사람과 팔려는 사람이 제시한 가격별 주문이에요. 개미굴은 종목 상세 차트 바로 아래에 매도·매수 각 10단계 호가와 잔량 막대를 보여 줘요. 잔량이 두터운 가격대는 매물벽·지지대로 참고할 수 있어요. (미국 주식은 호가 대신 안내 문구가 나와요)';
    }
    if (/충전|시드|입금|예수금/.test(s)) {
      return '💰 시드머니 충전: 왼쪽 ☰ 메뉴 › 💼 모의투자 화면 맨 아래에서 위 줄 마이너스 `-50만` `-100만` `-500만` `-1,000만` → 아래 줄 플러스 `+50만` `+100만` `+500만` `+1,000만` 버튼으로 충전 예정 금액을 조절한 뒤 `확인`을 눌러야 현금·원금에 반영돼요. 마이너스 버튼은 충전 예정 금액을 줄이며 0원 미만으로는 내려가지 않고, `충전 예정` 액수 옆 `되돌리기` 버튼을 누르면 충전 예정 금액이 0원으로 돌아가요. 최대 충전금액은 3천만원 입니다.(누적 충전 원금 기준) 충전이 완료되면 알림과 목소리 안내도 함께 울려요.';
    }
    if (/관리종목|관리/.test(s)) {
      return '🏷️ 관리종목: 종목 상세 이름 옆에 반투명 빨간 `관리` 배지가 붙어요. 관리종목은 투자 위험이 큰 종목이니 상세의 최종 분석과 함께 꼭 확인해 보세요.';
    }
    if (/다크모드|다크 모드|라이트\s*모드|화이트|배경색/.test(s)) {
      return '🌙 다크모드: 왼쪽 ☰ 메뉴의 `🌙 다크모드` 스위치로 바꿔요. 기본은 다크모드이고, 끄면 화이트(라이트) 모드로 전환되며 선택값이 저장돼요.\n\n' + HELPER_GUIDE_TEXT;
    }
    if (/알림|국장|미장|장 시작|장 마감|휴장/.test(s)) {
      return '🔔 장 알림: 왼쪽 ☰ 메뉴 › `🔔 알림 설정`에서 국장·미장 알림을 각각 켜고 끌 수 있어요.\n· 국장(한국시간 평일): 08:50 · 09:00 · 15:30\n· 미장(미국 동부시간 평일): 09:20 · 09:30 · 16:00 (서머타임 자동 반영)\n주말에는 울리지 않고, 공휴일(휴장일)은 아직 반영되지 않아요. Android 13 이상은 알림 권한이 필요해요.';
    }
    if (/매수|매도|주문|체결|사는 법|파는 법/.test(s)) {
      return '💬 매수·매도: 종목을 열면 아래 주문 카드에서 희망 단가와 수량(또는 주문 금액)을 입력한 뒤 `매수` 또는 `매도` 버튼을 눌러요. 바로 체결되지 않고 확인 팝업에서 `확인`을 눌러야 실제로 체결되고, 체결되면 알림과 목소리로 알려 줘요. (왼쪽 ☰ 메뉴 › 💼 모의투자에서 한국장·미국장을 고를 수 있어요)';
    }
    // 2) 테마·카테고리·뉴스·추천 등 나머지 기능 질문 → 전체 기능 안내 (v1.6.1)
    if (/테마|카테고리|뉴스|추천|급등주|관심\s*종목|지수|외국인|차트|환율|미국\s*주식|한국\s*주식|도우미/.test(s)) {
      return HELPER_GUIDE_TEXT;
    }
    return HELPER_FALLBACK;
  }

  function finishHelperThinking(entry, text) {
    helperPendingCount = Math.max(0, helperPendingCount - 1);
    var idx = helperLog.indexOf(entry);
    if (idx >= 0) helperLog[idx].text = String(text == null ? '' : text);
    renderHelperMessages();
    scrollHelperMessages();
  }

  function askHelper(question) {
    var q = String(question == null ? '' : question).trim();
    if (!q) return '';
    stopHelperSpeech();   // v1.6.1: 새 질문을 시작하면 읽던 답변 음성을 멈춘다
    var key = getHelperApiKey();
    if (!key) {
      // 키가 없으면 기존 내장 도우미로 즉시 답변
      pushHelperMessage('user', q);
      var a = helperAnswerFor(q);
      pushHelperMessage('assistant', a);
      scrollHelperMessages();
      if (helperOpen) speakHelper(a);   // v1.6.1: TTS ON 이면 답변을 소리로 읽어 준다 (도우미 창이 열려 있을 때)
      return a;
    }
    // 키가 있으면: "생각 중..." 말풍선을 띄우고 Gemini API 로 POST
    var prior = helperLog.slice();
    pushHelperMessage('user', q);
    var thinking = pushHelperMessage('assistant', HELPER_THINKING_TEXT);
    helperPendingCount++;
    scrollHelperMessages();
    var finish = function (text) { finishHelperThinking(thinking, text); if (helperOpen) speakHelper(text); };
    var fetchFn = null;
    try { fetchFn = (typeof window.fetch === 'function') ? window.fetch : ((typeof fetch === 'function') ? fetch : null); } catch (e0) { fetchFn = null; }
    if (!fetchFn && !helperNativeHttpAvailable()) {
      finish(helperGeminiErrorText({ helperKind: 'nofetch' }, q));
      return '';
    }
    var payload = helperGeminiPayload(prior, q);
    try {
      // v1.6.2: 기본(헤더 x-goog-api-key) → 404 시 모델 자동 탐색 → Vertex AI Express 폴백 · 성공 조합은 캐시
      helperGeminiAsk(fetchFn, key, payload).then(function (answer) {
        finish(answer);
      }, function (err) {
        finish(helperGeminiErrorText(err, q));
      });
    } catch (e) {
      finish(helperGeminiErrorText(e, q));
    }
    return '';
  }

  function submitHelperInput() {
    var inp = document.getElementById('helperInput');
    if (!inp) return '';
    var q = String(inp.value == null ? '' : inp.value).trim();
    if (!q) return '';
    inp.value = '';
    return askHelper(q);
  }

  function renderDrawerState() {
    renderDrawerMarket();
    renderDrawerTheme();
    refreshAlertUI();
    renderPaper();
    renderDrawerReportSummary();
    renderAntProfileUI();
    renderDrawerIpoScheduleBadge();
    renderNoticeUnreadBadge();   // 🔔 v2.1.3: 안 읽은 새 공지사항 개수 배지
    /* 📢 v2.0.10: 업데이트 공지 부제를 현재 앱 버전에 맞춰 자동 동기화 (버전이 올라가도 어긋나지 않게) */
    var relSub = document.getElementById('drawerReleaseNotesSub');
    if (relSub) relSub.textContent = 'v' + APP_VERSION + ' 주요 변경사항 보기';
  }

  function openDrawer() {
    var d = document.getElementById('sideDrawer');
    if (!d) return;
    drawerOpen = true;
    d.classList.remove('hidden');
    d.classList.add('open');
    var b = document.getElementById('drawerBackdrop');
    if (b) b.classList.remove('hidden');
    var btn = document.getElementById('btnMenu');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    renderDrawerState();
    refreshHangangTemp(false);   // 🌊 v1.6.2: 드로어를 열 때 한강 수온 갱신 (5분 캐시)
    maybeRefreshIpoSchedule();   // 🗓️ v2.0.1: 드로어를 열 때 공모주 일정 갱신 (5분 캐시 · 오늘 N건 배지)
    refreshNoticeUnreadCount(false);   // 🔔 v2.1.3: 드로어를 열 때 안 읽은 새 공지사항 개수 조회
    refreshChatUnreadCount(false);   // 💬 v2.1.5: 드로어를 열 때 안 읽은 새 채팅 개수 조회
  }

  function closeDrawer() {
    if (!drawerOpen) return;
    drawerOpen = false;
    var d = document.getElementById('sideDrawer');
    if (d) { d.classList.add('hidden'); d.classList.remove('open'); }
    var b = document.getElementById('drawerBackdrop');
    if (b) b.classList.add('hidden');
    var btn = document.getElementById('btnMenu');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    var panel = document.getElementById('alertPanel');
    if (panel) panel.classList.add('hidden');
    var ab = document.getElementById('btnDrawerAlerts');
    if (ab) ab.setAttribute('aria-expanded', 'false');
  }

  function toggleDrawer(force) {
    var show = (typeof force === 'boolean') ? force : !isDrawerOpen();
    if (show) openDrawer(); else closeDrawer();
  }

  // 드로어에서 시장 전환: 모의투자 화면에서 누르면 목록(관심 종목)으로 돌아오며 전환
  function onDrawerMarketClick(market) {
    var target = market === 'US' ? 'US' : 'KR';
    var wasPaper = activeTab === 'paper';
    closeDrawer();
    if (target !== currentMarket) switchMarket(target);
    if (wasPaper) setActiveTab('watch');
    renderDrawerState();
  }

  function onDrawerPaperClick() {
    closeDrawer();
    setActiveTab('paper');
  }

  /* ---------- 🌊 실시간 한강 수온 배지 (#drawerHangangTemp) — v1.6.2 ----------
   * 드로어 헤더 `메뉴` 와 `✕` 사이 빈 공간에 표시한다.
   * 1) https://api.hangang.life/ → https://api.ivl.is/hangangtemp/ 에서 실제 수온을 먼저 시도 → `🌊 한강 X.X°C`
   * 2) 실패하면 https://api.open-meteo.com/v1/forecast?...current=temperature_2m 로 서울 기온을 받아
   *    월별 한강 평균 수온 + 가중 평균으로 추정 → `🌊 한강 약 X.X°C (추정)`
   * 3) 둘 다 실패(오프라인) → 계절 기준 추정치 또는 `--°C (추정)`
   * 앱 시작 · 드로어 열 때 갱신(5분 캐시). */
  var HANGANG_TEMP_URLS = ['https://api.hangang.life/', 'https://api.ivl.is/hangangtemp/'];
  var HANGANG_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.9780&current=temperature_2m';
  var HANGANG_MONTH_BASE = [2.5, 3.0, 6.5, 11.5, 16.5, 21.0, 24.5, 26.0, 22.5, 17.5, 11.0, 4.5];   // 1월~12월 한강 평균 수온
  var HANGANG_CACHE_MS = 5 * 60 * 1000;   // 5분 캐시
  var hangangTempCache = null;   // { temp: number|null, kind: 'real' | 'est', airTemp: number|null, at: number }
  var hangangTempPending = false;

  function hangangRound1(v) {
    var n = Number(v);
    if (!isFinite(n)) return NaN;
    return Math.round(n * 10) / 10;
  }

  // 응답 JSON 어디에 있든 수온 후보를 찾아낸다 (waterTemp · temp · 수온 등 · -5~40 범위)
  function hangangExtractTemp(payload) {
    var json = payload;
    if (typeof json === 'string') {
      var raw = json.trim();
      // "3.2" · "3.2°C" 같은 단순 숫자(temperature) 응답
      if (/^-?\d+(\.\d+)?\s*(°c|℃|c|도)?$/i.test(raw)) {
        var bare = parseFloat(raw);
        if (isFinite(bare) && bare > -5 && bare < 40) return bare;
      }
      try { json = JSON.parse(raw); } catch (e) { return null; }
      if (typeof json === 'string') {
        var m0 = json.match(/-?\d+(\.\d+)?/);
        if (m0) { var b2 = parseFloat(m0[0]); if (isFinite(b2) && b2 > -5 && b2 < 40) return b2; }
        return null;
      }
    }
    if (typeof json === 'number' && isFinite(json)) return json;
    var preferred = null, fallback = null;
    function toNum(v) {
      if (typeof v === 'number' && isFinite(v)) return v;
      if (typeof v === 'string') {
        var m = v.match(/-?\d+(\.\d+)?/);
        if (m) { var n = parseFloat(m[0]); if (isFinite(n)) return n; }
      }
      return null;
    }
    function walk(node, keyName, depth) {
      if (node == null || depth > 4) return;
      var n = toNum(node);
      if (n !== null && n > -5 && n < 40) {
        var isPreferred = /water|수온|hangang|한강/i.test(keyName || '');
        var isTempKey = /temp|온도|수온/i.test(keyName || '');
        if (isTempKey || isPreferred) {
          if (isPreferred && preferred === null) preferred = n;
          else if (fallback === null) fallback = n;
        }
        return;
      }
      if (typeof node === 'object') {
        var keys = Object.keys(node);
        for (var i = 0; i < keys.length; i++) walk(node[keys[i]], keys[i], depth + 1);
      }
    }
    walk(json, '', 0);
    return preferred !== null ? preferred : fallback;
  }

  // 월별 한강 평균 수온 + 서울 기온 가중 평균 추정: min(28, max(1.0, base*0.75 + max(0.5, air*0.6+6)*0.25))
  function hangangEstimateTemp(airTemp, month) {
    var m = (typeof month === 'number' && month >= 1 && month <= 12) ? month : (new Date().getMonth() + 1);
    var base = HANGANG_MONTH_BASE[Math.max(0, Math.min(11, m - 1))];
    if (!isFinite(base)) return NaN;
    var air = (airTemp === null || typeof airTemp === 'undefined' || airTemp === '') ? NaN : Number(airTemp);
    if (!isFinite(air)) return hangangRound1(base);
    var est = base * 0.75 + Math.max(0.5, air * 0.6 + 6) * 0.25;
    return hangangRound1(Math.min(28, Math.max(1.0, est)));
  }

  function hangangTempText() {
    var c = hangangTempCache;
    // v1.6.3: 상단 드로어 배지 문구 — `🌊 한강물 X.X°C` / `🌊 한강물 약 X.X°C (추정)`
    if (!c || !isFinite(c.temp)) return '🌊 한강물 --°C (추정)';
    var t = hangangRound1(c.temp).toFixed(1);
    return c.kind === 'real' ? ('🌊 한강물 ' + t + '°C') : ('🌊 한강물 약 ' + t + '°C (추정)');
  }

  function renderHangangTemp() {
    var el = document.getElementById('drawerHangangTemp');
    if (!el) return hangangTempText();
    var c = hangangTempCache;
    var kind = (!c || !isFinite(c.temp)) ? 'unknown' : (c.kind === 'real' ? 'real' : 'est');
    el.textContent = hangangTempText();
    if (el.classList) {
      el.classList.remove('real'); el.classList.remove('est'); el.classList.remove('unknown');
      el.classList.add(kind);
    }
    if (el.setAttribute) {
      el.setAttribute('aria-label', hangangTempText());
      if (c && c.kind === 'real') el.setAttribute('title', '실시간 한강 수온');
      else if (c && isFinite(c.temp)) el.setAttribute('title', '서울 기온 기반 한강 수온 추정' + (isFinite(c.airTemp) ? (' · 서울 기온 ' + c.airTemp + '°C') : ''));
      else el.setAttribute('title', '한강 수온 정보를 불러오지 못했어요');
    }
    return hangangTempText();
  }

  function setHangangTemp(temp, kind, airTemp) {
    var t = hangangRound1(temp);
    hangangTempCache = {
      temp: isFinite(t) ? t : null,
      kind: kind === 'real' ? 'real' : 'est',
      airTemp: (airTemp === null || typeof airTemp === 'undefined' || !isFinite(Number(airTemp))) ? null : Number(airTemp),
      at: Date.now()
    };
    return renderHangangTemp();
  }

  function hangangFetchText(fetchFn, url) {
    var p;
    try { p = fetchFn.call(window, url, { method: 'GET' }); }
    catch (e) { return Promise.reject(e); }
    return Promise.resolve(p).then(function (res) {
      var status = (res && typeof res.status === 'number') ? res.status : 0;
      var failed = !res || (res.ok === false) || (status >= 400);
      if (failed) throw new Error('HTTP ' + status);
      return helperReadResponseText(res);
    });
  }

  function refreshHangangTemp(force) {
    var now = Date.now();
    if (!force && hangangTempCache && (now - hangangTempCache.at) < HANGANG_CACHE_MS) return renderHangangTemp();
    if (hangangTempPending) return hangangTempText();
    var fetchFn = null;
    try { fetchFn = (typeof window.fetch === 'function') ? window.fetch : ((typeof fetch === 'function') ? fetch : null); } catch (e) { fetchFn = null; }
    if (!fetchFn) { setHangangTemp(hangangEstimateTemp(null), 'est', null); return hangangTempText(); }
    hangangTempPending = true;
    function tryWeather() {
      return hangangFetchText(fetchFn, HANGANG_WEATHER_URL).then(function (txt) {
        var air = null;
        try {
          var j = JSON.parse(txt);
          if (j && j.current && j.current.temperature_2m != null) air = Number(j.current.temperature_2m);
        } catch (e) {}
        if (!isFinite(air)) { setHangangTemp(hangangEstimateTemp(null), 'est', null); return; }
        setHangangTemp(hangangEstimateTemp(air), 'est', air);
      }, function () {
        setHangangTemp(hangangEstimateTemp(null), 'est', null);   // 오프라인 → 계절 기준 추정치
      });
    }
    function tryReal(i) {
      if (i >= HANGANG_TEMP_URLS.length) return tryWeather();
      return hangangFetchText(fetchFn, HANGANG_TEMP_URLS[i]).then(function (txt) {
        var t = hangangExtractTemp(txt);
        if (t === null) return tryReal(i + 1);
        setHangangTemp(t, 'real', null);
      }, function () { return tryReal(i + 1); });
    }
    Promise.resolve().then(function () { return tryReal(0); }).then(
      function () { hangangTempPending = false; },
      function () { hangangTempPending = false; setHangangTemp(hangangEstimateTemp(null), 'est', null); });
    return hangangTempText();
  }

  /* ---------- 🔔 국장/미장 장 알림 토글 (APK 네이티브 브리지 · 드로어 내부) ---------- */
  function getNativeAlertState() {
    if (!window.NativeBridge || typeof window.NativeBridge.getAlertState !== 'function') return null;
    try { return JSON.parse(window.NativeBridge.getAlertState()); } catch (e) { return null; }
  }

  function renderAlertUI(state) {
    var item = document.getElementById('btnDrawerAlerts');
    var badge = document.getElementById('drawerAlertsBadge');
    var sub = document.getElementById('drawerAlertsSummary');
    var rows = document.getElementById('alertRows');
    var noBridge = document.getElementById('alertNoBridge');
    if (!state) {
      // 웹 미리보기(브리지 없음): 메뉴는 항상 보이고 패널에는 안내만
      var panel = document.getElementById('alertPanel');
      if (panel && !drawerOpen) panel.classList.add('hidden');
      if (badge) badge.textContent = '🔔';
      if (sub) sub.textContent = 'APK 앱에서만 설정할 수 있어요';
      if (rows) rows.classList.add('hidden');
      if (noBridge) noBridge.classList.remove('hidden');
      if (item) {
        item.classList.remove('alert-off');
        item.setAttribute('aria-pressed', 'false');
      }
      return;
    }
    var kr = !!state.krEnabled;
    var us = !!state.usEnabled;
    var perm = !!state.permission;
    if (rows) rows.classList.remove('hidden');
    if (noBridge) noBridge.classList.add('hidden');
    if (badge) badge.textContent = (kr || us) ? '🔔' : '🔕';
    if (sub) sub.textContent = '국장 ' + (kr ? 'ON' : 'OFF') + ' · 미장 ' + (us ? 'ON' : 'OFF');
    if (item) {
      item.classList.toggle('alert-off', !(kr || us));
      item.setAttribute('aria-pressed', (kr || us) ? 'true' : 'false');
      item.setAttribute('aria-label', '국장 알림 ' + (kr ? 'ON' : 'OFF') + ', 미장 알림 ' + (us ? 'ON' : 'OFF') + ' · 알림 설정');
    }
    var krBtn = document.getElementById('btnAlertKR');
    var usBtn = document.getElementById('btnAlertUS');
    if (krBtn) {
      krBtn.classList.toggle('on', kr);
      krBtn.textContent = kr ? 'ON' : 'OFF';
      krBtn.setAttribute('aria-checked', kr ? 'true' : 'false');
    }
    if (usBtn) {
      usBtn.classList.toggle('on', us);
      usBtn.textContent = us ? 'ON' : 'OFF';
      usBtn.setAttribute('aria-checked', us ? 'true' : 'false');
    }
    var permRow = document.getElementById('alertPermRow');
    if (permRow) permRow.classList.toggle('hidden', perm);
  }

  function refreshAlertUI() {
    renderAlertUI(getNativeAlertState());
  }

  function toggleAlertPanel(force) {
    var panel = document.getElementById('alertPanel');
    if (!panel) return;
    renderAlertUI(getNativeAlertState());
    var show = (typeof force === 'boolean') ? force : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !show);
    var ab = document.getElementById('btnDrawerAlerts');
    if (ab) ab.setAttribute('aria-expanded', show ? 'true' : 'false');
  }

  function onAlertMarketToggle(market) {
    var mkt = market === 'US' ? 'US' : 'KR';
    var state = getNativeAlertState();
    if (!state || !window.NativeBridge || typeof window.NativeBridge.setMarketAlertsEnabled !== 'function') return;
    var current = mkt === 'US' ? !!state.usEnabled : !!state.krEnabled;
    var want = !current;
    var next = null;
    try { next = JSON.parse(window.NativeBridge.setMarketAlertsEnabled(mkt, want)); } catch (e) { next = getNativeAlertState(); }
    if (next) renderAlertUI(next); else refreshAlertUI();
    var name = mkt === 'US' ? '미장' : '국장';
    if (want) {
      if (next && !next.permission) {
        toast(name + ' 알림을 켰어요. 알림 권한을 허용해 주세요.');
      } else {
        toast(name + ' 알림을 켰어요. (' + (mkt === 'US' ? '미국 동부 09:20 · 09:30 · 16:00' : '평일 08:50 · 09:00 · 15:30') + ')');
      }
    } else {
      toast(name + ' 알림을 껐어요.');
    }
  }

  function requestAlertPermission() {
    if (window.NativeBridge && typeof window.NativeBridge.requestNotificationPermission === 'function') {
      window.NativeBridge.requestNotificationPermission();
    }
  }

  window.__onAlertState = function (payload) {
    try {
      var s = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (s) renderAlertUI(s);
    } catch (e) {}
  };

  /* ---------- 🔔 알림 목소리 성별 (v1.5.9 — 👩 여자 기본 / 👨 남자 · v1.6.4: 버튼 문구에서 괄호 이름 제거) ----------
   * 선택값은 localStorage(stockchart.voicegender.v1)에 저장하고,
   * NativeBridge.setVoiceGender('female'|'male') 로 네이티브에 전달해
   * notifyTrade 가 성별에 맞는 MP3(trade_*_m.mp3 또는 trade_*.mp3)를 재생한다. */
  function normalizeVoiceGender(g) {
    return String(g == null ? '' : g).trim().toLowerCase() === 'male' ? 'male' : 'female';
  }

  function loadVoiceGender() {
    var saved = null;
    try { saved = storage.get(VOICE_GENDER_KEY); } catch (e) { saved = null; }
    if (!saved && window.NativeBridge && typeof window.NativeBridge.getVoiceGender === 'function') {
      try { saved = window.NativeBridge.getVoiceGender(); } catch (e) {}
    }
    voiceGender = normalizeVoiceGender(saved);
  }

  function syncVoiceGenderNative() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.setVoiceGender === 'function') {
        window.NativeBridge.setVoiceGender(voiceGender);
      }
    } catch (e) {}
  }

  // v1.5.9: 알림 목소리 선택 시 "안녕하세요." 샘플 음성만 재생 (상단 알림 없음 · 브리지 없으면 조용히 스킵)
  function previewVoiceNative(gender) {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.previewVoice === 'function') {
        window.NativeBridge.previewVoice(gender === 'male' ? 'male' : 'female');
      }
    } catch (e) {}
  }

  function renderVoiceGenderUI() {
    var female = document.getElementById('btnVoiceFemale');
    var male = document.getElementById('btnVoiceMale');
    var isMale = voiceGender === 'male';
    if (female) {
      female.classList.toggle('active', !isMale);
      female.setAttribute('aria-pressed', !isMale ? 'true' : 'false');
    }
    if (male) {
      male.classList.toggle('active', isMale);
      male.setAttribute('aria-pressed', isMale ? 'true' : 'false');
    }
  }

  function setVoiceGender(gender, opts) {
    voiceGender = normalizeVoiceGender(gender);
    try { storage.set(VOICE_GENDER_KEY, voiceGender); } catch (e) {}
    syncVoiceGenderNative();
    renderVoiceGenderUI();
    if (!opts || !opts.silent) {
      previewVoiceNative(voiceGender);   // v1.5.9: 선택한 목소리로 "안녕하세요." 샘플 바로 재생
      toast('알림 목소리를 ' + (voiceGender === 'male' ? '👨 남자' : '👩 여자') + '로 바꿨어요.');
    }
    return voiceGender;
  }

  window.__onAlertPermissionResult = function (granted) {
    refreshAlertUI();
    toast(granted ? '알림 권한이 허용됐어요. 장 알림을 보내드릴게요.' : '알림 권한이 없으면 장 알림을 받을 수 없어요.');
  };

  /* ---------- 🔔 v1.8.0: 관심종목 급등락(±5%) · 목표가 알림 ----------
   *  - 왼쪽 ☰ 드로어 알림 설정: `관심종목 급등락(±5%) 알림` ON/OFF (localStorage stockchart.alert_surge.v1 · 기본 ON)
   *  - 종목 상세 화면: 상한 목표가 / 하한 목표가 설정·해제 (localStorage stockchart.price_alerts.v1)
   *  - 시세 갱신(refreshQuotes / refreshPaperQuotes) 때 조건 도달 시 상단 배너 + NativeBridge.notifyPriceAlert(title, body)
   *    · 급등락은 관심 종목・당일・방향별 1회, 목표가는 종목・방향별 1회만 울린다 (하루가 지나면 다시 울림). */
  function normalizeSurgeAlert(v) {
    if (v === false || v === 0) return false;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'off' || s === '0' || s === 'false' || s === 'no') return false;
    return true;   // 저장값 없음 → 기본 ON
  }

  function loadSurgeAlertSetting() {
    var raw = null;
    try { raw = storage.get(ALERT_SURGE_KEY); } catch (e) { raw = null; }
    surgeAlertEnabled = normalizeSurgeAlert(raw);
    renderSurgeAlertUI();
    return surgeAlertEnabled;
  }

  function renderSurgeAlertUI() {
    var btn = document.getElementById('btnAlertSurge');
    if (btn) {
      btn.classList.toggle('on', !!surgeAlertEnabled);
      btn.textContent = surgeAlertEnabled ? 'ON' : 'OFF';
      btn.setAttribute('aria-checked', surgeAlertEnabled ? 'true' : 'false');
    }
    var sum = document.getElementById('drawerAlertsSummary');
    if (sum && typeof getNativeAlertState === 'function') {
      var state = getNativeAlertState();
      if (state) {
        sum.textContent = '국장 ' + (state.krEnabled ? 'ON' : 'OFF') + ' · 미장 ' + (state.usEnabled ? 'ON' : 'OFF');
      }
    }
  }

  function setSurgeAlertEnabled(enabled, opts) {
    surgeAlertEnabled = !!enabled;
    try { storage.set(ALERT_SURGE_KEY, surgeAlertEnabled ? 'on' : 'off'); } catch (e) {}
    renderSurgeAlertUI();
    syncBackgroundAlertsNative();
    if (!opts || !opts.silent) {
      toast(surgeAlertEnabled ? '관심종목 급등락(±5%) 알림을 켰어요.' : '관심종목 급등락(±5%) 알림을 껐어요.');
    }
    return surgeAlertEnabled;
  }

  function toggleSurgeAlert() {
    return setSurgeAlertEnabled(!surgeAlertEnabled);
  }

  /* ---------- 🔔 v1.9.0: 백그라운드 시세 감시 (JobScheduler 약 15분 주기 · 앱이 꺼져 있어도 목표가·±5% 급등락 알림) ----------
   *  - 왼쪽 ☰ `알림 설정`의 `백그라운드 시세 감시` 토글(#btnAlertBgWatch · localStorage stockchart.bg_watch.v1 · 기본 ON)
   *  - 관심종목(국내·미국 코드·이름), 목표가 알림(priceAlerts), 급등락 알림 ON/OFF, 전체 음소거(globalMute),
   *    백그라운드 감시 ON/OFF, 오늘 이미 보낸 알림 키(sentKeys)를 JSON 으로 NativeBridge.syncBackgroundAlerts(json) 에 전달
   *    → MainActivity → MarketAlertJobService.syncConfig → SharedPreferences 저장 + JobScheduler 예약/취소
   *  - 앱을 다시 열었을 때 네이티브(백그라운드)가 보낸 알림 키를 합쳐 중복 알림을 막는다. */
  function normalizeBgWatch(v) {
    if (v === false || v === 0) return false;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'off' || s === '0' || s === 'false' || s === 'no') return false;
    return true;
  }

  function loadBgWatchSetting() {
    var raw = null;
    try { raw = storage.get(BG_WATCH_KEY); } catch (e) { raw = null; }
    bgWatchEnabled = normalizeBgWatch(raw);
    renderBgWatchUI();
    return bgWatchEnabled;
  }

  function renderBgWatchUI() {
    var btn = document.getElementById('btnAlertBgWatch');
    if (btn) {
      btn.classList.toggle('on', !!bgWatchEnabled);
      btn.textContent = bgWatchEnabled ? 'ON' : 'OFF';
      btn.setAttribute('aria-checked', bgWatchEnabled ? 'true' : 'false');
    }
  }

  function setBgWatchEnabled(enabled, opts) {
    bgWatchEnabled = !!enabled;
    try { storage.set(BG_WATCH_KEY, bgWatchEnabled ? 'on' : 'off'); } catch (e) {}
    renderBgWatchUI();
    syncBackgroundAlertsNative();
    if (!opts || !opts.silent) {
      toast(bgWatchEnabled ? '백그라운드 시세 감시를 켰어요. 약 15분마다 목표가 · 급등락을 확인해 알려 드려요.' : '백그라운드 시세 감시를 껐어요.');
    }
    return bgWatchEnabled;
  }

  function toggleBgWatch() {
    return setBgWatchEnabled(!bgWatchEnabled);
  }

  function collectWatchCodesForBackground(market) {
    var out = [], seen = {};
    var wl = watchlists[market];
    if (!wl || !wl.groups) return out;
    wl.groups.forEach(function (g) {
      (g.stocks || []).forEach(function (s) {
        if (!s || !s.code) return;
        var c = String(s.code).toUpperCase();
        if (seen[c]) return;
        seen[c] = true;
        out.push({ code: c, name: String(s.name || c) });
      });
    });
    return out;
  }

  function collectSentKeysForBackground() {
    var keys = {};
    ensureAlertSentDay();
    Object.keys(surgeAlertSent.keys || {}).forEach(function (k) { if (surgeAlertSent.keys[k]) keys[k] = true; });
    Object.keys(priceAlertSent.keys || {}).forEach(function (k) { if (priceAlertSent.keys[k]) keys[k] = true; });
    return keys;
  }

  /* ---------- 🎉 v2.0.8: 백그라운드 예약 주문 자동 체결 (MarketAlertJobService + JS 동기화) ----------
   *  - buildBackgroundAlertConfig 의 paperOrders 로 대기 중 예약 주문(종목코드·시장·매수/매도·수량·조건가·조건종류·수수료율)을
   *    네이티브(MarketAlertJobService)에 넘긴다.
   *  - 백그라운드 잡은 해당 시장이 장중(OPEN)일 때만 조건을 검사해 체결 큐(pendingBgExecutions)에 기록 + '🎉 예약 주문 체결 알림' 푸시.
   *  - 앱을 다시 열면(getBackgroundAlertState + 초기화/복귀) pendingBgExecutions 를 모의투자 잔고·보유종목·거래내역·수익률 캘린더·
   *    클라우드에 반영하고, 완료 id 를 localStorage(stockchart.bg_exec_done.v1) 에 기록해 중복 반영을 막는다.
   *    반영한 id 는 bgExecAck 로 네이티브에 돌려보내 체결 큐에서 지운다. */
  var BG_EXEC_DONE_KEY = 'stockchart.bg_exec_done.v1';

  function loadBgExecDone() {
    var m = {};
    try {
      var raw = storage.get(BG_EXEC_DONE_KEY);
      if (raw) m = JSON.parse(raw) || {};
    } catch (e) { m = {}; }
    return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
  }

  function saveBgExecDone(m) {
    try { storage.set(BG_EXEC_DONE_KEY, JSON.stringify(m || {})); } catch (e) {}
  }

  function collectPaperOrdersForBackground() {
    var out = [];
    (pendingOrders || []).forEach(function (o) {
      if (!o || !o.id || !o.code) return;
      var us = o.market === 'US';
      var rate = 1;
      if (us) {
        rate = fxCache.rate || (o.amtKrw && o.price * o.qty ? (Number(o.amtKrw) / (Number(o.price) * Number(o.qty))) : 1);
        if (!(rate > 0)) rate = 1;
      }
      out.push({
        id: String(o.id),
        code: String(o.code).toUpperCase(),
        name: String(o.name || o.code),
        market: us ? 'US' : 'KR',
        side: o.side === 'sell' ? 'sell' : 'buy',
        kind: o.side === 'sell' ? (o.kind === 'stopLoss' ? 'stopLoss' : 'takeProfit') : 'limit',
        qty: Number(o.qty) || 0,
        price: Number(o.price) || 0,
        amtKrw: Number(o.amtKrw) || 0,
        rate: rate,
        feeRate: us ? US_PAPER_FEE_RATE : KR_PAPER_FEE_RATE,
        taxRate: (!us && o.side === 'sell') ? KR_PAPER_TAX_RATE : 0
      });
    });
    return out;
  }

  function collectBgExecAck() {
    var done = loadBgExecDone();
    var keys = Object.keys(done);
    if (keys.length > 200) keys = keys.slice(-200);
    return keys;
  }

  function getNativeBackgroundAlertState() {
    if (typeof window === 'undefined' || !window.NativeBridge || typeof window.NativeBridge.getBackgroundAlertState !== 'function') return null;
    try { return JSON.parse(window.NativeBridge.getBackgroundAlertState()); } catch (e) { return null; }
  }

  // 백그라운드 잡이 체결 큐(pendingBgExecutions)에 남긴 예약 주문을 모의투자 잔고·보유종목·거래내역·수익률 캘린더·클라우드에 반영한다.
  function applyBackgroundExecutions(stateArg) {
    var state = stateArg || getNativeBackgroundAlertState();
    if (!state || !Array.isArray(state.pendingBgExecutions) || !state.pendingBgExecutions.length) return 0;
    var done = loadBgExecDone();
    var ack = [];
    var applied = 0;
    state.pendingBgExecutions.forEach(function (ex) {
      if (!ex) return;
      var id = String(ex.id || '');
      if (!id) return;
      if (done[id]) { ack.push(id); return; }              // 이미 반영된 체결 — 중복 방지
      var idx = -1;
      for (var i = 0; i < pendingOrders.length; i++) {
        if (String(pendingOrders[i].id) === id) { idx = i; break; }
      }
      if (idx < 0) {                                        // 이미 취소·반영된 주문 — 큐에서 지우기만 한다
        done[id] = Date.now();
        ack.push(id);
        return;
      }
      var o = pendingOrders[idx];
      pendingOrders.splice(idx, 1);
      var us = o.market === 'US';
      var rate = Number(ex.rate);
      if (!(rate > 0)) {
        rate = us ? (fxCache.rate || (o.amtKrw && o.price * o.qty ? (Number(o.amtKrw) / (Number(o.price) * Number(o.qty))) : 1)) : 1;
      }
      // ⏱ v2.1.6: 백그라운드 체결도 네이티브가 기록한 현재가(ex.fillPrice) 기준으로 체결 (없으면 예약가)
      var execPrice = normTradePrice(ex.fillPrice, us);
      if (execPrice == null) execPrice = normTradePrice(o.price, us);
      if (execPrice == null) execPrice = o.price;
      var amtLocal = execPrice * o.qty;
      var amtKrw = amtLocal * rate;
      var ctx = {
        side: o.side, code: o.code, nm: o.name, price: execPrice, n: o.qty, us: us, rate: rate,
        amtLocal: amtLocal, amtKrw: amtKrw, reserved: true, orderId: o.id, orderKind: o.kind
      };
      var ok = executePaperTrade(ctx);
      done[id] = Date.now();
      ack.push(id);
      if (ok) {
        applied += 1;
        var what = o.side === 'buy' ? '매수' : (o.kind === 'stopLoss' ? '손절 매도' : '익절 매도');
        showTopAlertBanner('🎉 예약 주문 체결 · ' + o.name + ' ' + fmtNum(o.qty) + '주 ' + what + ' · ' + fmtOrderPrice(execPrice, o.market));
      } else {
        showTopAlertBanner('⏳ 예약 주문 취소 · ' + o.name + ' (잔액 또는 보유 수량 부족)');
      }
    });
    if (ack.length) {
      saveBgExecDone(done);
      savePendingOrders();
      renderPendingOrders();
      updateTradeUI();
      renderPaper();
      syncBackgroundAlertsNative();   // bgExecAck 전송 → 네이티브 체결 큐 정리
    }
    return applied;
  }

  function buildBackgroundAlertConfig() {
    var pa = {};
    Object.keys(priceAlerts || {}).forEach(function (code) {
      var e = priceAlerts[code];
      if (!e) return;
      pa[String(code).toUpperCase()] = { upper: e.upper == null ? null : e.upper, lower: e.lower == null ? null : e.lower, market: e.market === 'US' ? 'US' : 'KR' };
    });
    return JSON.stringify({
      bgWatch: !!bgWatchEnabled,
      surge: !!surgeAlertEnabled,
      globalMute: !!globalMute,
      threshold: SURGE_ALERT_THRESHOLD,
      watchKR: collectWatchCodesForBackground('KR'),
      watchUS: collectWatchCodesForBackground('US'),
      priceAlerts: pa,
      paperOrders: collectPaperOrdersForBackground(),
      bgExecAck: collectBgExecAck(),
      feeRates: { krFee: KR_PAPER_FEE_RATE, krTax: KR_PAPER_TAX_RATE, usFee: US_PAPER_FEE_RATE },
      sentKeys: collectSentKeysForBackground()
    });
  }

  function syncBackgroundAlertsNative() {
    try {
      if (typeof window !== 'undefined' && window.NativeBridge && typeof window.NativeBridge.syncBackgroundAlerts === 'function') {
        window.NativeBridge.syncBackgroundAlerts(buildBackgroundAlertConfig());
        return true;
      }
    } catch (e) {}
    return false;
  }

  // 앱이 꺼진 동안 백그라운드 잡이 보낸 알림 키를 앱 쪽 중복 방지 기록에 합친다.
  function mergeNativeBackgroundSent(stateArg) {
    var state = stateArg || null;
    if (!state && typeof window !== 'undefined' && window.NativeBridge && typeof window.NativeBridge.getBackgroundAlertState === 'function') {
      try { state = JSON.parse(window.NativeBridge.getBackgroundAlertState()); } catch (e) { state = null; }
    }
    if (!state || !Array.isArray(state.sentKeys) || !state.sentKeys.length) return 0;
    ensureAlertSentDay();
    var today = surgeAlertSent.day;
    var merged = 0;
    state.sentKeys.forEach(function (k) {
      k = String(k || '');
      var parts = k.split('|');
      if (parts.length !== 3 || parts[0] !== today) return;
      var dir = parts[2];
      if (dir === 'up' || dir === 'down') {
        if (!surgeAlertSent.keys[k]) { surgeAlertSent.keys[k] = true; merged += 1; }
      } else if (dir === 'upper' || dir === 'lower') {
        if (!priceAlertSent.keys[k]) { priceAlertSent.keys[k] = true; merged += 1; }
      }
    });
    if (merged) saveAlertSentStates();
    return merged;
  }

  /* ---------- 📱 v1.10.0: 홈 화면 위젯(시안 1 · 통합형 4×2) 데이터 동기화 ----------
   *  - 지수 3종(코스피·코스닥·나스닥) · 관심종목 최대 3개 · 모의투자 요약(보유 종목/원금/현금/환율 포함)을
   *    NativeBridge.syncWidgetData(json) 로 넘겨 SharedPreferences(gaemigul_widget_prefs) 에 저장하고
   *    GaemigulWidgetProvider.updateAllWidgets 로 위젯을 즉시 갱신한다.
   *  - 위젯은 약 30분마다(updatePeriodMillis 1800000) · 새로고침 버튼(ACTION_REFRESH_WIDGET) 시
   *    네이버 금융 polling API 를 직접 조회해 지수·관심종목·모의투자 손익을 다시 계산한다. */
  function cacheWidgetQuotes(map, market) {
    if (!map) return;
    Object.keys(map).forEach(function (code) {
      var q = map[code];
      if (!q || q.price == null) return;
      widgetQuoteCache[String(code).toUpperCase()] = { price: q.price, ratio: q.ratio, dir: q.dir || 'EVEN' };
    });
  }

  function widgetFunShort(diff) {
    var fb = paperFunBadge(diff);
    if (fb.dir === 'flat') return '아직 본전이에요';
    return fb.emoji + ' ' + fb.item + ' ' + fmtNum(fb.count) + (fb.suffix || '');
  }

  function collectWidgetWatch() {
    var out = [], seen = {};
    ['KR', 'US'].forEach(function (mk) {
      var wl = watchlists[mk];
      if (!wl || !wl.groups) return;
      wl.groups.forEach(function (g) {
        (g.stocks || []).forEach(function (s) {
          if (!s || !s.code || out.length >= WIDGET_MAX_WATCH) return;
          var code = String(s.code).toUpperCase();
          if (seen[code]) return;
          seen[code] = true;
          var c = widgetQuoteCache[code] || (mk === currentMarket ? quotes[code] : null) || paperQuotes[code] || null;
          out.push({
            code: code,
            name: String(s.name || (c && c.name) || code),
            market: mk,
            price: (c && c.price != null) ? c.price : null,
            ratio: (c && c.ratio != null) ? c.ratio : null,
            dir: (c && c.dir) || 'EVEN'
          });
        });
      });
    });
    return out;
  }

  function buildWidgetData() {
    var idx = {};
    ['KOSPI', 'KOSDAQ', 'NASDAQ'].forEach(function (k) {
      var d = widgetIndices[k];
      if (d && d.price != null) {
        idx[k] = { name: d.name, price: d.price, ratio: d.ratio == null ? 0 : d.ratio, dir: d.dir || 'EVEN' };
      }
    });
    var sum = paperTotalSummary();
    var holdings = (paper.holdings || []).map(function (h) {
      return { code: h.code, name: h.name, ccy: h.ccy, qty: h.qty, avg: h.avg };
    });
    return {
      updatedAt: Date.now(),
      indices: idx,
      watch: collectWidgetWatch(),
      paper: {
        count: holdings.length,
        principal: Number(paper.principal) || 0,
        cash: Number(paper.cash) || 0,
        fxRate: fxCache.rate || 0,
        cost: sum.cost,
        val: sum.val,
        pnl: sum.diff,
        pnlPct: sum.pct,
        sub: '보유 ' + holdings.length + '종목 · ' + widgetFunShort(sum.diff),
        holdings: holdings
      }
    };
  }

  function syncWidgetDataNative(force) {
    try {
      if (typeof window === 'undefined' || !window.NativeBridge ||
          typeof window.NativeBridge.syncWidgetData !== 'function') return false;
      var now = Date.now();
      if (!force && (now - widgetLastSyncAt) < WIDGET_SYNC_MIN_INTERVAL_MS) {
        if (!widgetSyncTimer) {
          widgetSyncTimer = setTimeout(function () {
            widgetSyncTimer = null;
            syncWidgetDataNative(true);
          }, WIDGET_SYNC_MIN_INTERVAL_MS);
        }
        return false;
      }
      widgetLastSyncAt = now;
      window.NativeBridge.syncWidgetData(JSON.stringify(buildWidgetData()));
      return true;
    } catch (e) { return false; }
  }

  function normalizePriceAlertEntry(e) {
    if (!e || typeof e !== 'object') return null;
    var upper = num(e.upper), lower = num(e.lower);
    upper = (upper != null && upper > 0) ? upper : null;
    lower = (lower != null && lower > 0) ? lower : null;
    if (upper == null && lower == null) return null;
    return { upper: upper, lower: lower, market: e.market === 'US' ? 'US' : 'KR' };
  }

  function loadPriceAlerts() {
    var obj = {};
    try {
      var raw = storage.get(PRICE_ALERTS_KEY);
      if (raw) obj = JSON.parse(raw);
    } catch (e) { obj = {}; }
    priceAlerts = {};
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      Object.keys(obj).forEach(function (code) {
        var e = normalizePriceAlertEntry(obj[code]);
        if (e) priceAlerts[String(code).toUpperCase()] = e;
      });
    }
    return priceAlerts;
  }

  function savePriceAlerts() {
    storage.set(PRICE_ALERTS_KEY, JSON.stringify(priceAlerts));
    syncBackgroundAlertsNative();
    scheduleCloudSave();          // 🔐 v2.0.5: 목표가 알림 변경 → 클라우드 자동 저장
  }

  function getPriceAlert(code) {
    return priceAlerts[String(code || '').toUpperCase()] || null;
  }

  function renderPriceAlertUI(fillInputs) {
    var sec = document.getElementById('secPriceAlert');
    if (!sec) return;
    var us = currentMarket === 'US';
    var uUnit = document.getElementById('priceAlertUpperUnit');
    var lUnit = document.getElementById('priceAlertLowerUnit');
    if (uUnit) uUnit.textContent = us ? '$' : '원';
    if (lUnit) lUnit.textContent = us ? '$' : '원';
    var pa = currentCode ? getPriceAlert(currentCode) : null;
    var status = document.getElementById('priceAlertStatus');
    if (status) {
      if (pa) {
        var parts = [];
        if (pa.upper != null) parts.push('상한 ' + fmtOrderPrice(pa.upper, pa.market));
        if (pa.lower != null) parts.push('하한 ' + fmtOrderPrice(pa.lower, pa.market));
        status.textContent = parts.join(' · ');
      } else {
        status.textContent = '설정 없음';
      }
    }
    if (fillInputs) {
      var ui = document.getElementById('priceAlertUpperInput');
      var li = document.getElementById('priceAlertLowerInput');
      if (ui) ui.value = (pa && pa.upper != null) ? String(pa.upper) : '';
      if (li) li.value = (pa && pa.lower != null) ? String(pa.lower) : '';
      var pm = document.getElementById('priceAlertMsg');
      if (pm) { pm.textContent = ''; pm.className = 'trade-msg'; }
    }
  }

  function setPriceAlertFromUI() {
    if (!currentCode) return false;
    var uEl = document.getElementById('priceAlertUpperInput');
    var lEl = document.getElementById('priceAlertLowerInput');
    var upper = uEl ? num(uEl.value) : null;
    var lower = lEl ? num(lEl.value) : null;
    if (upper != null && upper <= 0) upper = null;
    if (lower != null && lower <= 0) lower = null;
    var m = document.getElementById('priceAlertMsg');
    function say(t, cls) { if (m) { m.textContent = t; m.className = 'trade-msg' + (cls ? ' ' + cls : ''); } }
    if (upper == null && lower == null) { say('상한 목표가 또는 하한 목표가를 1 이상 입력해 주세요', 'err'); return false; }
    if (upper != null && lower != null && upper <= lower) { say('상한 목표가는 하한 목표가보다 커야 해요', 'err'); return false; }
    var code = currentCode;
    priceAlerts[code] = { upper: upper, lower: lower, market: currentMarket };
    savePriceAlerts();
    clearPriceAlertSentFor(code);   // 목표가를 새로 설정하면 오늘의 알림 기록을 지워 다시 울릴 수 있게 한다
    renderPriceAlertUI(false);
    var parts = [];
    if (upper != null) parts.push('상한 ' + fmtOrderPrice(upper, currentMarket));
    if (lower != null) parts.push('하한 ' + fmtOrderPrice(lower, currentMarket));
    say('목표가 알림을 설정했어요 · ' + parts.join(' · '), 'ok');
    return true;
  }

  function clearPriceAlertFromUI() {
    var code = currentCode;
    if (!code) return false;
    var had = !!priceAlerts[code];
    delete priceAlerts[code];
    savePriceAlerts();
    clearPriceAlertSentFor(code);
    var ui = document.getElementById('priceAlertUpperInput');
    if (ui) ui.value = '';
    var li = document.getElementById('priceAlertLowerInput');
    if (li) li.value = '';
    renderPriceAlertUI(false);
    var m = document.getElementById('priceAlertMsg');
    if (m) { m.textContent = had ? '목표가 알림을 해제했어요' : '해제할 목표가 알림이 없어요'; m.className = 'trade-msg' + (had ? ' ok' : ''); }
    return had;
  }

  function loadAlertSentState(key) {
    var st = null;
    try {
      var raw = storage.get(key);
      if (raw) st = JSON.parse(raw);
    } catch (e) { st = null; }
    var day = ymd(new Date());
    if (!st || typeof st !== 'object' || st.day !== day) return { day: day, keys: {} };
    return { day: day, keys: (st.keys && typeof st.keys === 'object') ? st.keys : {} };
  }

  function loadAlertSentStates() {
    surgeAlertSent = loadAlertSentState(SURGE_ALERT_SENT_KEY);
    priceAlertSent = loadAlertSentState(PRICE_ALERT_SENT_KEY);
  }

  function saveAlertSentStates() {
    try {
      storage.set(SURGE_ALERT_SENT_KEY, JSON.stringify(surgeAlertSent));
      storage.set(PRICE_ALERT_SENT_KEY, JSON.stringify(priceAlertSent));
    } catch (e) {}
    syncBackgroundAlertsNative();
  }

  function ensureAlertSentDay() {
    var day = ymd(new Date());
    if (surgeAlertSent.day !== day) surgeAlertSent = { day: day, keys: {} };
    if (priceAlertSent.day !== day) priceAlertSent = { day: day, keys: {} };
  }

  function clearPriceAlertSentFor(code) {
    code = String(code || '').toUpperCase();
    Object.keys(priceAlertSent.keys).forEach(function (k) {
      if (k.split('|')[1] === code) delete priceAlertSent.keys[k];
    });
    saveAlertSentStates();
  }

  function notifyPriceAlertNative(title, body) {
    try {
      if (typeof window === 'undefined' || !window.NativeBridge ||
          typeof window.NativeBridge.notifyPriceAlert !== 'function') return false;
      window.NativeBridge.notifyPriceAlert(String(title || ''), String(body || ''));
      return true;
    } catch (e) { return false; }
  }

  // 시세 갱신 때 급등락(±5%) · 목표가 도달을 검사해 상단 배너 + 휴대폰 알림을 보낸다.
  function checkPriceAlerts(quoteMap, market) {
    var fired = [];
    if (!quoteMap) return fired;
    ensureAlertSentDay();
    var day = surgeAlertSent.day;
    var watchCodes = allCodes();
    var changed = false;
    Object.keys(quoteMap).forEach(function (code) {
      var q = quoteMap[code];
      if (!q || q.price == null) return;
      var upCode = String(code).toUpperCase();
      var qIsUs = (q.currency === 'USD') || market === 'US';
      var nm = q.name || upCode;
      // 1) 관심종목 급등락(±5%) — 당일·방향별 1회
      if (surgeAlertEnabled && q.ratio != null && isFinite(q.ratio) && watchCodes.indexOf(upCode) >= 0) {
        var dir = q.ratio >= SURGE_ALERT_THRESHOLD ? 'up' : (q.ratio <= -SURGE_ALERT_THRESHOLD ? 'down' : '');
        if (dir) {
          var sk = day + '|' + upCode + '|' + dir;
          if (!surgeAlertSent.keys[sk]) {
            surgeAlertSent.keys[sk] = true;
            changed = true;
            var label = dir === 'up' ? '급등' : '급락';
            var emoji = dir === 'up' ? '📈' : '📉';
            var body = nm + ' ' + signedPct(q.ratio) + ' · ' + fmtOrderPrice(q.price, qIsUs ? 'US' : 'KR');
            fired.push({ kind: 'surge', dir: dir, code: upCode, name: nm, ratio: q.ratio, price: q.price });
            showTopAlertBanner(emoji + ' ' + label + ' 알림 · ' + body);
            notifyPriceAlertNative(label + ' 알림 · ' + nm, body);
          }
        }
      }
      // 2) 목표가 알림 — 종목·방향별 1회 (목표가를 새로 설정하면 다시 울림)
      var pa = priceAlerts[upCode];
      if (pa) {
        if (pa.upper != null && q.price >= pa.upper) {
          var uk = day + '|' + upCode + '|upper';
          if (!priceAlertSent.keys[uk]) {
            priceAlertSent.keys[uk] = true;
            changed = true;
            var uBody = '상한 목표가 ' + fmtOrderPrice(pa.upper, pa.market) + ' 도달 · 현재 ' + fmtOrderPrice(q.price, pa.market);
            fired.push({ kind: 'target', dir: 'upper', code: upCode, name: nm, price: q.price, target: pa.upper });
            showTopAlertBanner('🎯 목표가 도달 · ' + nm + ' · ' + uBody);
            notifyPriceAlertNative('목표가 도달 · ' + nm, uBody);
          }
        }
        if (pa.lower != null && q.price <= pa.lower) {
          var lk = day + '|' + upCode + '|lower';
          if (!priceAlertSent.keys[lk]) {
            priceAlertSent.keys[lk] = true;
            changed = true;
            var lBody = '하한 목표가 ' + fmtOrderPrice(pa.lower, pa.market) + ' 도달 · 현재 ' + fmtOrderPrice(q.price, pa.market);
            fired.push({ kind: 'target', dir: 'lower', code: upCode, name: nm, price: q.price, target: pa.lower });
            showTopAlertBanner('🎯 목표가 도달 · ' + nm + ' · ' + lBody);
            notifyPriceAlertNative('목표가 도달 · ' + nm, lBody);
          }
        }
      }
    });
    if (changed) saveAlertSentStates();
    return fired;
  }

  /* ---------- 🔊🎵 알림음 · 배경음악 볼륨 (v1.6.3 — 드로어 🔔 알림 설정 패널) ----------
   * #alertVolumeRange(기본 100%) · #bgmVolumeRange(기본 30%) 슬라이더(0~100 step 5)를 움직이면
   * 즉시 localStorage(stockchart.alert_volume.v1 / stockchart.bgm_volume.v1)에 저장하고
   * NativeBridge.setAlertVolume(pct) / setBgmVolume(pct) 로 네이티브에 전달한다.
   * (배경음악은 체결 음성 · 도우미 TTS 재생 동안 네이티브가 25% 비율로 낮추었다가 복원한다.) */
  function normalizeAlertVolume(v) {
    if (v === null || typeof v === 'undefined' || v === '') return 100;
    var n = Number(v);
    if (!isFinite(n)) return 100;
    n = Math.round(n);
    if (n < 0) return 0;
    if (n > 100) return 100;
    return n;
  }

  function normalizeBgmVolume(v) {
    if (v === null || typeof v === 'undefined' || v === '') return 30;
    var n = Number(v);
    if (!isFinite(n)) return 30;
    n = Math.round(n);
    if (n < 0) return 0;
    if (n > 100) return 100;
    return n;
  }

  function loadAlertVolume() {
    var saved = null;
    try { saved = storage.get(ALERT_VOLUME_KEY); } catch (e) { saved = null; }
    if ((saved === null || typeof saved === 'undefined' || saved === '') &&
        window.NativeBridge && typeof window.NativeBridge.getAlertVolume === 'function') {
      try { saved = window.NativeBridge.getAlertVolume(); } catch (e2) {}
    }
    alertVolume = normalizeAlertVolume(saved);
    return alertVolume;
  }

  function loadBgmVolume() {
    var saved = null;
    try { saved = storage.get(BGM_VOLUME_KEY); } catch (e) { saved = null; }
    if ((saved === null || typeof saved === 'undefined' || saved === '') &&
        window.NativeBridge && typeof window.NativeBridge.getBgmVolume === 'function') {
      try { saved = window.NativeBridge.getBgmVolume(); } catch (e2) {}
    }
    bgmVolume = normalizeBgmVolume(saved);
    return bgmVolume;
  }

  function syncAlertVolumeNative() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.setAlertVolume === 'function') {
        window.NativeBridge.setAlertVolume(alertVolume);
      }
    } catch (e) {}
  }

  function syncBgmVolumeNative() {
    try {
      if (window.NativeBridge && typeof window.NativeBridge.setBgmVolume === 'function') {
        window.NativeBridge.setBgmVolume(bgmVolume);
      }
    } catch (e) {}
  }

  function renderAlertVolumeUI() {
    var range = document.getElementById('alertVolumeRange');
    var val = document.getElementById('alertVolumeVal');
    if (range) range.value = String(alertVolume);
    if (val) val.textContent = alertVolume + '%';
    return alertVolume;
  }

  function renderBgmVolumeUI() {
    var range = document.getElementById('bgmVolumeRange');
    var val = document.getElementById('bgmVolumeVal');
    if (range) range.value = String(bgmVolume);
    if (val) val.textContent = bgmVolume + '%';
    return bgmVolume;
  }

  function setAlertVolume(pct, opts) {
    alertVolume = normalizeAlertVolume(pct);
    try { storage.set(ALERT_VOLUME_KEY, String(alertVolume)); } catch (e) {}
    syncAlertVolumeNative();
    renderAlertVolumeUI();
    if (opts && opts.toast) {
      try { toast('알림음 볼륨을 ' + alertVolume + '% 로 바꿨어요.'); } catch (e2) {}
    }
    return alertVolume;
  }

  function setBgmVolume(pct, opts) {
    bgmVolume = normalizeBgmVolume(pct);
    try { storage.set(BGM_VOLUME_KEY, String(bgmVolume)); } catch (e) {}
    syncBgmVolumeNative();
    renderBgmVolumeUI();
    if (opts && opts.toast) {
      try { toast('배경음악 볼륨을 ' + bgmVolume + '% 로 바꿨어요.'); } catch (e2) {}
    }
    return bgmVolume;
  }

  /* ❤️ v2.1.7: 종목 상세 상단 하트 버튼 — 현재 종목이 관심종목(어느 그룹이든)에 담겨 있으면 채워진 빨간 하트 */
  function isInWatchlist(code) {
    if (!code) return false;
    return groupsWithStock(code).length > 0;
  }

  function renderDetailWatchHeart() {
    var btn = document.getElementById('btnDetailWatchHeart');
    if (!btn) return;
    var on = !!currentCode && isInWatchlist(currentCode);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = on ? '관심종목에서 해제' : '관심종목에 추가';
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  }

  function toggleDetailWatchHeart() {
    if (!currentCode) return;
    var code = currentCode;
    var nm = detailName() || code;
    if (isInWatchlist(code)) {
      removeFromWatchlist(code);
      detailChooserOpen = false;
      renderDetailWatchHeart();
      afterWatchlistChange();
      toast('❤️ ‘' + nm + '’을(를) 관심종목에서 뺐어요.');
      return;
    }
    var res = addStockToGroup('mine', { code: code, name: nm });
    renderDetailWatchHeart();
    if (res && res.ok) {
      detailChooserOpen = false;
      refreshAfterAdd(code);
      updateDetailHeader();
      afterWatchlistChange();
      toast('❤️ ‘' + nm + '’을(를) 나의 관심 종목에 추가했어요.');
    } else {
      toast('이미 ‘' + ((res && res.group && res.group.name) || '나의 관심 종목') + '’에 있습니다.');
    }
  }

  function renderDetailAction() {
    renderDetailWatchHeart();
    var el = document.getElementById('detailAction');
    if (!el) return;
    if (!currentCode) { el.innerHTML = ''; return; }
    var members = groupsWithStock(currentCode);
    var remain = groupsNotContaining(currentCode);
    var html = '';
    if (members.length) {
      html += '<div class="detail-groups"><span class="glabel">담긴 그룹</span>' +
        members.map(function (g) {
          return '<span class="dgroup-chip"><span class="dgroup-name">' + esc(g.name) + '</span>' +
            '<button class="dgroup-del" data-drmgid="' + esc(g.id) + '" aria-label="' + esc(g.name) + '에서 삭제">✕</button></span>';
        }).join('') + '</div>';
    }
    if (remain.length) {
      html += '<button id="btnWatchAdd" class="primary-btn">' +
          (members.length ? '＋ 다른 카테고리 · 그룹에 추가' : '＋ 관심 종목 · 카테고리에 추가') + '</button>' +
        '<div id="detailGroupChooser" class="group-chooser' + (detailChooserOpen ? '' : ' hidden') + '">' +
          '<span class="glabel">어느 그룹에 추가할까요?</span>' +
          remain.map(function (g) {
            return '<button class="g-choice" data-dgid="' + esc(g.id) + '">' + esc(g.name) + '</button>';
          }).join('') +
        '</div>';
    } else if (members.length) {
      html += '<div class="detail-all-groups">모든 그룹에 이미 담겨 있습니다.</div>';
    }
    el.innerHTML = html;
  }

  function renderAllDetailPanels() {
    renderSignalPanel();
    renderLevelsPanels();
    renderIndPanel();
    renderVerdictPanel();
  }

  /* ============================================================
   * 🔗 v2.1.9: 종목명을 어디서든 누르면 종목 상세로 이동
   *  - stockLinkAttrs(code, name, market): 링크 요소(또는 이름을 감싼 카드)에 붙는 data-sl-* 속성
   *  - stockLinkHtml(code, name, market, cls): 이름을 감싸는 <span class="stock-link" role="button" tabindex="0">
   *    (다른 버튼·카드 안에 들어가므로 중첩 <button> 대신 span + 위임 클릭 — 거래내역 .th-open-btn 과 같은 피드백)
   *  - onStockLinkClick(e): 클릭 위임 — 열려 있는 모달을 닫고 시장을 맞춘 뒤 종목 상세(차트·주문) 열기
   * ============================================================ */
  function normalizeStockLinkMarket(market) {
    var m = String(market == null ? '' : market).trim().toUpperCase();
    if (!m) return '';
    if (m === 'US' || m === 'USA' || m === 'USD' || m === '미국' || m === '미국주식' || m === '나스닥' || m === '뉴욕' || m === '아멕스' || m === 'NASDAQ' || m === 'NYSE' || m === 'AMEX') return 'US';
    if (m === 'KR' || m === 'KOR' || m === 'KRW' || m === '국내' || m === '국내주식' || m === '한국' || m === '코스피' || m === '코스닥' || m === 'KOSPI' || m === 'KOSDAQ') return 'KR';
    return '';
  }
  function stockLinkMarketOf(code, market) {
    var m = normalizeStockLinkMarket(market);
    if (m) return m;
    var c = String(code == null ? '' : code).trim().toUpperCase();
    if (/^\d[0-9A-Z]{5}$/.test(c)) return 'KR';   // 국내 6자리 코드(005930 · 0158J0 등)
    if (/^[A-Z][A-Z0-9.\-]{0,9}$/.test(c)) return 'US';   // 미국 티커(AAPL · BRK.B 등)
    return 'KR';
  }
  function stockLinkAttrs(code, name, market) {
    var c = String(code == null ? '' : code).trim().toUpperCase();
    if (!c) return '';
    var nm = String(name == null ? '' : name) || c;
    return ' data-sl-code="' + esc(c) + '" data-sl-name="' + esc(nm) + '" data-sl-market="' + stockLinkMarketOf(c, market) + '"';
  }
  function stockLinkHtml(code, name, market, cls) {
    var c = String(code == null ? '' : code).trim().toUpperCase();
    var nm = String(name == null ? '' : name) || c;
    if (!c) return esc(nm);
    return '<span class="stock-link' + (cls ? ' ' + cls : '') + ' stock-link-in" role="button" tabindex="0"' +
      stockLinkAttrs(c, nm, market) + ' aria-label="' + esc(nm) + ' 종목 상세 보기">' + esc(nm) + '</span>';
  }

  // 종목명 링크를 누르면: 열려 있던 모달을 모두 닫고 → 시장 전환 → 종목 상세(차트·매수/매도 주문) 열기
  function closeModalsForStockLink() {
    if (isTradeHistoryOpen()) closeTradeHistoryModal();
    if (isPaperDetailOpen()) closePaperDetailModal();
    if (isPnlCalendarOpen()) closePnlCalendar();
    if (isPaperReportOpen()) closePaperReport();
    if (isAvgDownOpen()) closeAvgDownModal();
    if (isOrderEditOpen()) closePendingOrderEdit();
    if (isAiGuideOpen()) closeAiTradeGuide();
    if (isBoardOpen()) closeBoard();
    if (isChatOpen()) closeChat();
    if (isRankOpen()) closeRanking();
    if (isWeeklyLeagueOpen()) closeWeeklyLeague();
    if (isOtherAntProfileOpen()) closeOtherAntProfile();
    if (isIpoScheduleOpen()) closeIpoSchedule();
    if (isDrawerOpen()) closeDrawer();
  }
  function openStockDetailFromLink(code, name, market) {
    var c = String(code == null ? '' : code).trim().toUpperCase();
    if (!c) return false;
    var mkt = stockLinkMarketOf(c, market);
    closeModalsForStockLink();
    if (mkt !== currentMarket) switchMarket(mkt);
    openDetail(c, name || c, mkt === 'US' ? '미국' : '');
    return true;
  }
  function onStockLinkClick(e) {
    var t = e && e.target;
    var el = t && t.closest ? t.closest('[data-sl-code]') : null;
    if (!el) return false;
    var code = el.getAttribute('data-sl-code');
    if (!code) return false;
    if (e.stopPropagation) e.stopPropagation();
    if (e.preventDefault) e.preventDefault();
    return openStockDetailFromLink(code, el.getAttribute('data-sl-name'), el.getAttribute('data-sl-market'));
  }

  function openDetail(code, name, market) {
    currentCode = code;
    detailFallback = { name: name || '', market: market || '' };
    currentTf = 'day';
    detailChooserOpen = false;
    chartState = null;
    chartSeq++;
    hideVerdictPanel();
    showView('detail');
    document.getElementById('detailBody').scrollTop = 0;
    setTfTabs('day');
    document.getElementById('tfTabs').classList.toggle('us-only', isUS());
    updateDetailHeader();
    updateDetailQuote();
    renderDetailAction();
    renderAllDetailPanels();
    showChartMessage('데이터를 불러오는 중…');
    if (!quotes[code]) fetchQuoteFor(code);
    if (isUS()) {
      if (!usBasicCache[code]) fetchUsBasic(code);
      fetchUsdKrw(false);
    }
    renderDividendSection(code);   // 💰 v1.10.0: 종목 상세 배당 정보 (로딩 → 국내 detail / 미국 basic 응답)
    loadForeignInvestor(code);
    loadOrderbook(code);
    loadManageStatus(code);
    loadDetailNews(code);   // 📰 v2.0.0: 종목별 최신 관련 뉴스 피드 (#secNews)
    resetTradeUI();
    updateTradeUI();
    var seq = chartSeq;
    getCandles(code, 'day', false).then(function (candles) {
      if (seq !== chartSeq || currentCode !== code || currentTf !== 'day') return;
      renderAllDetailPanels();
      prepareChart(code, 'day', candles);
      updateChartInfo(null);
    }).catch(function (err) {
      if (seq !== chartSeq || currentCode !== code) return;
      dailyError[code] = true;
      showChartMessage('차트를 불러오지 못했습니다: ' + (err && err.message ? err.message : ''));
      renderAllDetailPanels();
    });
  }

  function closeDetail() {
    showView('list');
    currentCode = null;
    chartState = null;
    chartSeq++;
    orderbookSeq++;
    manageSeq++;
    detailNewsSeq++;
    renderManageBadge(false);
    hideVerdictPanel();
    hideForeignSection();
    resetTradeUI();
    updateListQuotes();
    updateAllSignals();
    var segNow2 = currentSegTab();
    if (segNow2 === 'gainers') renderGainers();
    if (segNow2 === 'losers') renderLosers();
    if (segNow2 === 'search') renderSearchResults();
  }

  function loadChartForTf(tf, force) {
    var code = currentCode;
    if (!code) return;
    var seq = ++chartSeq;
    showChartMessage('데이터를 불러오는 중…');
    getCandles(code, tf, force).then(function (candles) {
      if (seq !== chartSeq || currentCode !== code || currentTf !== tf) return;
      prepareChart(code, tf, candles);
      updateChartInfo(null);
    }).catch(function (err) {
      if (seq !== chartSeq || currentCode !== code || currentTf !== tf) return;
      showChartMessage('차트를 불러오지 못했습니다: ' + (err && err.message ? err.message : ''));
    });
  }

  /* v1.6.8: 분봉 자동 갱신 — 차트를 지우지 않고 조용히 새 데이터로 다시 그린다(보던 범위 유지 · 요청 중복 방지)
   * v1.9.0: 1분(3초) · 5분(15초) · 15분(30초) · 60분(60초) 주기로 분봉 4종 모두 조용히 갱신 */
  var minuteQuietBusy = false;
  var minuteQuietLastAt = {};
  function refreshMinuteChartQuiet(force) {
    if (minuteQuietBusy) return null;
    var code = currentCode;
    if (!code || !isIntradayTf(currentTf)) return null;
    var tf = currentTf;
    var cfg = TF_CONFIG[tf] || {};
    var interval = cfg.refreshMs || MINUTE_TTL_MS;
    var now = Date.now();
    if (!force && minuteQuietLastAt[tf] && (now - minuteQuietLastAt[tf]) < interval) return null;
    minuteQuietBusy = true;
    minuteQuietLastAt[tf] = now;
    var epoch = stateEpoch;
    var market = currentMarket;
    return getCandles(code, tf, true).then(function (candles) {
      minuteQuietBusy = false;
      if (epoch !== stateEpoch || market !== currentMarket || currentCode !== code || currentTf !== tf) return null;
      if (!isDetailActive()) return null;
      prepareChart(code, tf, candles, { preserveView: true });
      updateChartInfo(null);
      return candles;
    }, function () { minuteQuietBusy = false; return null; });
  }

  /* v1.6.8: 상세 화면 3초 자동 갱신 — 분봉 차트 · (국장) 호가. 현재가·지수는 3초 타이머(refreshQuotes)가 함께 갱신한다. */
  function refreshDetailFast() {
    if (!isDetailActive() || !currentCode) return;
    if (isIntradayTf(currentTf)) refreshMinuteChartQuiet();
    if (!isUS()) refreshOrderbookQuiet(currentCode);
  }

  function manualDetailRefresh() {
    var btn = document.getElementById('btnDetailRefresh');
    if (!currentCode || btn.classList.contains('spinning')) return;
    var code = currentCode;
    btn.classList.add('spinning');
    var started = Date.now();
    if (isUS()) {
      delete usBasicCache[code];
      fetchUsBasic(code);
      fetchUsdKrw(true);
    } else {
      loadForeignInvestor(code);
      delete manageCache[code];
      loadManageStatus(code);
    }
    loadOrderbook(code);
    loadDetailNews(code);   // 📰 v2.0.0: 새로고침 시 관련 뉴스도 다시 조회
    refreshQuotes()
      .then(function () { return ensureDaily(code, true); })
      .then(function () {
        if (currentCode !== code) return null;
        renderAllDetailPanels();
        return loadChartForTf(currentTf, true);
      })
      .then(function () {
        if (currentCode === code) updateDetailQuote();
      })
      .catch(function (err) {
        toast('새로고침 실패: ' + (err && err.message ? err.message : ''));
      })
      .then(function () {
        var wait = Math.max(0, 600 - (Date.now() - started));
        setTimeout(function () { btn.classList.remove('spinning'); }, wait);
      });
  }

  function indItem(name, tag, tone, value, sub) {
    return '<div class="ind-item">' +
      '<div class="ind-top"><span class="ind-name">' + name + '</span>' +
        (tag && tag !== '—' ? '<span class="ind-tag ' + (tone || 'neutral') + '">' + esc(tag) + '</span>' : '') +
      '</div>' +
      '<div class="ind-val">' + esc(value) + '</div>' +
      (sub ? '<div class="ind-sub">' + esc(sub) + '</div>' : '') +
    '</div>';
  }

  /* ② 종합 신호 */
  function renderSignalPanel() {
    var el = document.getElementById('signalBody');
    if (!el || !currentCode) return;
    var e = dailyCache[currentCode];
    if (!e || !e.analysis) {
      el.innerHTML = '<div class="muted pad">' +
        (dailyError[currentCode] ? '일봉 데이터를 불러오지 못해 신호를 계산할 수 없습니다.' : '일봉 데이터를 불러오는 중…') +
        '</div>';
      return;
    }
    var a = e.analysis;
    if (!a.ok) {
      el.innerHTML = '<div class="muted pad">' + esc(a.error || '신호를 계산할 수 없습니다.') + '</div>';
      return;
    }
    var pct = Math.max(0, Math.min(100, 50 + a.score * 5));
    var scoreTxt = (a.score > 0 ? '+' : '') + a.score;
    var reasonsHtml = a.reasons.map(function (r) {
      var mark = r.tone === 'pos' ? '▲' : r.tone === 'neg' ? '▼' : '•';
      var dtxt = r.delta === 0 ? '' : ((r.delta > 0 ? '+' : '') + r.delta);
      return '<li><span class="rsn-mark ' + r.tone + '">' + mark + '</span>' +
        '<span class="rsn-text">' + esc(r.text) + '</span>' +
        '<span class="rsn-delta ' + r.tone + '">' + dtxt + '</span></li>';
    }).join('');
    el.innerHTML =
      '<div class="sig-head"><span class="sig-verdict ' + a.vclass + '">' + a.verdict + '</span>' +
        '<span class="sig-score">신호 점수 ' + scoreTxt + '</span></div>' +
      '<div class="gauge"><div class="gauge-mid"></div><div class="gauge-knob" style="left:' + pct + '%"></div></div>' +
      '<div class="gauge-scale"><span>매도 우위</span><span>중립</span><span>매수 우위</span></div>' +
      '<div class="sig-note">기준 ' + fmtYmdK(a.lastDate) + ' 종가 ' + fmtMoney(a.lastClose) + ' · 점수 ±3 이상이면 매수/매도 우위로 판정</div>' +
      '<ul class="reasons">' + reasonsHtml + '</ul>';
  }

  /* ③-a 지지선·저항선 */
  function renderZonePanel() {
    var el = document.getElementById('zoneBody');
    if (!el || !currentCode) return;
    var lv = getLevelsFor(currentCode);
    if (!lv) {
      el.innerHTML = '<div class="muted pad">' + (dailyError[currentCode] ? '일봉 데이터를 불러오지 못해 지지·저항선을 계산할 수 없습니다.' : '지지선·저항선을 계산하는 중…') + '</div>';
      return;
    }
    function itemHtml(tag, z, kind) {
      var distCls = z.distPct >= 0 ? 'up' : 'down';
      return '<div class="zone-item">' +
        '<span class="zone-tag ' + kind + '">' + tag + '</span>' +
        '<span class="zone-price">' + fmtMoney(z.price) + '</span>' +
        '<span class="zone-dist ' + distCls + '">' + signedPct(z.distPct) + '</span>' +
        '<span class="zone-src">' + esc(z.sources.join(' · ')) + (z.isAtr ? ' (ATR 추정)' : '') + '</span>' +
      '</div>';
    }
    el.innerHTML =
      '<div class="zone-sub">저항선 · 지지선 분석 <span class="muted" style="font-weight:500;margin-left:auto">기준 종가 ' + fmtMoney(lv.price) + ' · ATR ' + fmtMoney(lv.atr) + '</span></div>' +
      '<div class="zone-cols">' +
        '<div class="zone-block res">' +
          '<div class="zone-head res">▲ 저항선 (현재가 위) <span class="zh-note">상승 여력</span></div>' +
          itemHtml('1차 저항', lv.resistances[0], 'res') +
          itemHtml('2차 저항', lv.resistances[1], 'res') +
        '</div>' +
        '<div class="zone-block sup">' +
          '<div class="zone-head sup">▼ 지지선 (현재가 아래) <span class="zh-note">하락 여유</span></div>' +
          itemHtml('1차 지지', lv.supports[0], 'sup') +
          itemHtml('2차 지지', lv.supports[1], 'sup') +
        '</div>' +
      '</div>' +
      '<div class="zone-comment ' + lv.positionTone + '"><span class="zc-label">현재 위치</span>' + esc(lv.positionText) + '</div>';
  }

  /* ③-b 매수·매도 타점 */
  function renderTpPanel() {
    var el = document.getElementById('tpBody');
    if (!el || !currentCode) return;
    var lv = getLevelsFor(currentCode);
    if (!lv) {
      el.innerHTML = '<div class="muted pad">' + (dailyError[currentCode] ? '일봉 데이터를 불러오지 못해 타점을 계산할 수 없습니다.' : '매수·매도 타점을 계산하는 중…') + '</div>';
      return;
    }
    var P = lv.price;
    function dist(p) { return (p - P) / P * 100; }
    function row(tag, tagCls, p, priceCls, reason) {
      var d = dist(p);
      return '<div class="tp-row">' +
        '<span class="tp-tag ' + tagCls + '">' + tag + '</span>' +
        '<span class="tp-price ' + (priceCls || '') + '">' + fmtMoney(p) + '</span>' +
        '<span class="tp-dist ' + (d >= 0 ? 'up' : 'down') + '">' + signedPct(d) + '</span>' +
        '<span class="tp-reason">' + esc(reason) + '</span>' +
      '</div>';
    }
    function srcText(lvItem) {
      return lvItem.sources.join(' · ') + (lvItem.isAtr ? ' (ATR 추정)' : '') + ' 기준';
    }
    var rrTxt = lv.rr != null ? ('1 : ' + lv.rr.toFixed(1)) : '—';
    el.innerHTML =
      '<div class="tp-title">매수 · 매도 타점 <span class="muted" style="font-weight:500;margin-left:auto">기준 종가 ' + fmtMoney(P) + '</span></div>' +
      '<div class="tp-group buy">' +
        '<div class="tp-head buy">매수 타점 — 분할 매수 참고</div>' +
        row('1차 매수', 'buy', lv.buy.t1.price, '', '1차 지지선 — ' + srcText(lv.buy.t1)) +
        row('2차 매수', 'buy', lv.buy.t2.price, '', '2차 지지선 — ' + srcText(lv.buy.t2)) +
        '<div class="tp-now' + (lv.buy.now ? '' : ' wait') + '">' + (lv.buy.now ? '✔ ' : '⏳ ') + esc(lv.buy.nowText) + '</div>' +
      '</div>' +
      '<div class="tp-group sell">' +
        '<div class="tp-head sell">매도 타점 — 목표가 · 익절</div>' +
        row('1차 목표', 'sell', lv.sell.t1.price, '', '1차 저항선 — ' + srcText(lv.sell.t1)) +
        row('2차 목표', 'sell', lv.sell.t2.price, '', '2차 저항선 — ' + srcText(lv.sell.t2)) +
      '</div>' +
      '<div class="tp-group stop">' +
        '<div class="tp-head stop">손절 기준 — 추세 이탈</div>' +
        row('손절', 'stop', lv.sell.stop.price, '', lv.sell.stop.sources.join(' · ') + ' — 이탈 시 추세 훼손으로 판단') +
      '</div>' +
      '<div class="tp-meta">' +
        '<span>손익비(현재가 기준 · 1차 목표/손절) <b>' + rrTxt + '</b></span>' +
        '<span>ATR(14일) <b>' + fmtMoney(lv.atr) + ' (' + lv.atrPct.toFixed(1) + '%)</b></span>' +
        '<span>현재가 위치 <b>' + (lv.posRatio * 100).toFixed(0) + '%</b> (지지→저항)</span>' +
      '</div>';
  }

  function renderLevelsPanels() {
    renderZonePanel();
    renderTpPanel();
  }

  /* ④ 기술적 지표 */
  function renderIndPanel() {
    var el = document.getElementById('indBody');
    if (!el || !currentCode) return;
    var e = dailyCache[currentCode];
    if (!e || !e.analysis || !e.analysis.ok) {
      el.innerHTML = '<div class="muted pad">' +
        (dailyError[currentCode] ? '일봉 데이터를 불러오지 못했습니다.' : '일봉 데이터를 불러오는 중…') +
        '</div>';
      return;
    }
    var a = e.analysis, ind = a.indicators;
    var items = [];
    items.push(indItem('이동평균 (5 / 20 / 60일)', ind.maLayout, ind.maTone,
      '5일 ' + fmtChartVal(ind.ma5) + ' · 20일 ' + fmtChartVal(ind.ma20) + ' · 60일 ' + fmtChartVal(ind.ma60),
      ind.ma20 != null ? ('현재가 ' + fmtMoney(a.lastClose) + '은 20일선 대비 ' + signedPct((a.lastClose - ind.ma20) / ind.ma20 * 100)) : ''));
    items.push(indItem('RSI (14)', ind.rsiTag, ind.rsiTone,
      ind.rsi != null ? ind.rsi.toFixed(1) : '—',
      '70 이상 과매수 · 30 이하 과매도'));
    items.push(indItem('MACD (12, 26, 9)', ind.macdTag, ind.macdTone,
      'MACD ' + fmtSignedMarket(ind.macd) + ' · 신호 ' + fmtSignedMarket(ind.macdSignal) + ' · 히스토그램 ' + fmtSignedMarket(ind.macdHist),
      '12일 EMA − 26일 EMA의 차이와 9일 신호선'));
    items.push(indItem('볼린저밴드 (20, 2)', ind.bbTag, ind.bbTone,
      '상단 ' + fmtChartVal(ind.bbUpper) + ' · 중단 ' + fmtChartVal(ind.bbMid) + ' · 하단 ' + fmtChartVal(ind.bbLower),
      ind.pctB != null ? ('%B ' + (ind.pctB * 100).toFixed(0) + '% (0%=하단 · 100%=상단)' + (ind.bbWidth != null ? ' · 밴드폭 ' + ind.bbWidth.toFixed(1) + '%' : '')) : ''));
    items.push(indItem('거래량 추세 (5일 평균 대비)', ind.volTag, ind.volTone,
      ind.volRatio != null ? ind.volRatio.toFixed(2) + '배' : '—',
      (ind.volume != null ? '최근 ' + fmtVolume(ind.volume) : '') + (ind.avgVol5 != null ? ' · 5일 평균 ' + fmtVolume(ind.avgVol5) : '')));
    el.innerHTML = '<div class="ind-list">' + items.join('') + '</div>';
  }

  /* ============================================================
   * 12. 차트 그리기 (캔버스, 외부 라이브러리 없음)
   * ============================================================ */
  var CHART_H = 320;

  function roundRect(ctx, x, y, w, h, r) {
    if (w < 2 * r) r = w / 2;
    if (h < 2 * r) r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function maColor(p) {
    var light = isLightTheme();
    if (p === '5') return light ? '#C98A00' : '#FFD166';
    if (p === '20') return light ? '#D6336C' : '#FF7AB6';
    if (p === '120') return light ? '#7C3AED' : '#C084FC';
    return light ? '#0F8A7A' : '#5EEAD4';
  }

  function fmtAxisPrice(p) {
    if (isUS()) return fmtUsd(p);
    var r = Math.round(p);
    if (Math.abs(r) >= 100000) return fmtNum(r);
    if (Math.abs(r) >= 100) return String(r);
    return r.toFixed(1);
  }

  function fmtAxisDate(t, tf) {
    if (tf === 'month') return t.slice(2, 4) + '.' + t.slice(4, 6);
    if (isIntradayTf(tf)) return t.slice(4, 6) + '/' + t.slice(6, 8) + ' ' + t.slice(8, 10) + ':' + t.slice(10, 12);
    return t.slice(2, 4) + '.' + t.slice(4, 6) + '.' + t.slice(6, 8);
  }

  function fmtCrossDate(t, tf) {
    if (isIntradayTf(tf)) return t.slice(4, 6) + '/' + t.slice(6, 8) + ' ' + t.slice(8, 10) + ':' + t.slice(10, 12);
    if (tf === 'month') return t.slice(0, 4) + '년 ' + t.slice(4, 6) + '월';
    var d = t.slice(0, 4) + '.' + t.slice(4, 6) + '.' + t.slice(6, 8);
    return tf === 'week' ? d + ' 주간' : d;
  }

  /* ============================================================
   * 12-b. ⚙️ v1.6.8: 차트 설정 (상단지표 6 · 하단지표 8 · 설정 7)
   * ============================================================ */
  function findChartSettingDef(key) {
    var cats = ['top', 'bottom', 'general'];
    for (var i = 0; i < cats.length; i++) {
      var arr = CHART_SETTING_DEFS[cats[i]];
      for (var j = 0; j < arr.length; j++) if (arr[j].key === key) return arr[j];
    }
    return null;
  }

  function defaultChartSettings() {
    var out = {};
    ['top', 'bottom', 'general'].forEach(function (cat) {
      CHART_SETTING_DEFS[cat].forEach(function (d) { out[d.key] = !!d.def; });
    });
    return out;
  }

  function normalizeChartSettingValue(v) {
    if (v === true || v === 1) return true;
    if (v === false || v === 0) return false;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'on' || s === '1' || s === 'true' || s === 'yes') return true;
    if (s === 'off' || s === '0' || s === 'false' || s === 'no' || s === '') return false;
    return !!v;
  }

  function normalizeChartSettings(raw) {
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw); } catch (e) { raw = null; }
    }
    var out = defaultChartSettings();
    if (raw && typeof raw === 'object') {
      ['top', 'bottom', 'general'].forEach(function (cat) {
        CHART_SETTING_DEFS[cat].forEach(function (d) {
          if (Object.prototype.hasOwnProperty.call(raw, d.key)) out[d.key] = normalizeChartSettingValue(raw[d.key]);
        });
      });
      // 중첩 형태({top:{ma:true}})도 받아 준다
      ['top', 'bottom', 'general'].forEach(function (cat) {
        var sub = raw[cat];
        if (sub && typeof sub === 'object') {
          CHART_SETTING_DEFS[cat].forEach(function (d) {
            if (Object.prototype.hasOwnProperty.call(sub, d.key)) out[d.key] = normalizeChartSettingValue(sub[d.key]);
          });
        }
      });
    }
    return out;
  }

  function getChartSettings() {
    if (!chartSettings) chartSettings = defaultChartSettings();
    var out = {};
    Object.keys(chartSettings).forEach(function (k) { out[k] = !!chartSettings[k]; });
    return out;
  }

  function isChartSettingOn(key) {
    if (!chartSettings) chartSettings = defaultChartSettings();
    if (Object.prototype.hasOwnProperty.call(chartSettings, key)) return !!chartSettings[key];
    var d = findChartSettingDef(key);
    return d ? !!d.def : false;
  }

  function loadChartSettings() {
    var raw = null;
    try { raw = storage.get(CHART_SETTINGS_KEY); } catch (e) { raw = null; }
    chartSettings = normalizeChartSettings(raw);
    return getChartSettings();
  }

  function saveChartSettings() {
    try { storage.set(CHART_SETTINGS_KEY, JSON.stringify(getChartSettings())); } catch (e) {}
  }

  function applyChartSettings() {
    renderChartControlsVisibility();
    if (chartState && isDetailActive()) {
      drawChart();
      updateChartInfo(null);
    }
    return getChartSettings();
  }

  function setChartSettings(next) {
    chartSettings = normalizeChartSettings(next);
    saveChartSettings();
    applyChartSettings();
    return getChartSettings();
  }

  /* ---------- 차트 설정 모달 ---------- */
  function isChartSettingsOpen() {
    var el = document.getElementById('chartSettingsModal');
    return !!el && !el.classList.contains('hidden');
  }

  function chartSettingsRowHtml(d, pending) {
    var on = !!pending[d.key];
    var hasInfo = !!d.desc;
    var descHidden = !!chartSettingsInfoHidden[d.key];
    return '<div class="cs-row" data-cs-row="' + d.key + '">' +
      '<div class="cs-row-main">' +
        '<div class="cs-row-label"><span>' + esc(d.label) + '</span>' +
          (hasInfo ? '<button type="button" class="cs-info" data-cs-info="' + d.key + '" aria-label="' + esc(d.label) + ' 설명" aria-expanded="' + (descHidden ? 'false' : 'true') + '">ⓘ</button>' : '') +
        '</div>' +
        (hasInfo ? '<div class="cs-desc' + (descHidden ? ' hidden' : '') + '" data-cs-desc="' + d.key + '">' + esc(d.desc) + '</div>' : '') +
      '</div>' +
      '<button type="button" class="cs-switch' + (on ? ' on' : '') + '" data-cs-toggle="' + d.key + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + esc(d.label) + ' 켜기/끄기"><span class="cs-knob"></span></button>' +
    '</div>';
  }

  function renderChartSettingsModal() {
    if (!chartSettingsPending) chartSettingsPending = getChartSettings();
    var tabs = [['top', '상단지표'], ['bottom', '하단지표'], ['general', '설정']];
    var tabEl = document.getElementById('chartSettingsTabs');
    if (tabEl) {
      tabEl.innerHTML = tabs.map(function (t) {
        var active = chartSettingsTab === t[0];
        return '<button type="button" class="cs-tab' + (active ? ' active' : '') + '" data-cs-tab="' + t[0] + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '">' + t[1] + '</button>';
      }).join('');
    }
    var body = document.getElementById('chartSettingsBody');
    if (body) {
      var defs = CHART_SETTING_DEFS[chartSettingsTab] || CHART_SETTING_DEFS.top;
      body.innerHTML = defs.map(function (d) { return chartSettingsRowHtml(d, chartSettingsPending); }).join('');
    }
    return true;
  }

  function openChartSettings() {
    chartSettingsPending = getChartSettings();
    chartSettingsInfoHidden = {};
    renderChartSettingsModal();
    var modal = document.getElementById('chartSettingsModal');
    if (modal) modal.classList.remove('hidden');
    return true;
  }

  function closeChartSettings() {
    var modal = document.getElementById('chartSettingsModal');
    if (modal) modal.classList.add('hidden');
    chartSettingsPending = null;
    return true;
  }

  function setChartSettingsTab(tab) {
    if (!CHART_SETTING_DEFS[tab]) return chartSettingsTab;
    chartSettingsTab = tab;
    renderChartSettingsModal();
    return chartSettingsTab;
  }

  function getChartSettingsTab() { return chartSettingsTab; }

  function getChartSettingsPending() {
    if (!chartSettingsPending) chartSettingsPending = getChartSettings();
    var out = {};
    Object.keys(chartSettingsPending).forEach(function (k) { out[k] = !!chartSettingsPending[k]; });
    return out;
  }

  function toggleChartSettingPending(key) {
    if (!findChartSettingDef(key)) return null;
    if (!chartSettingsPending) chartSettingsPending = getChartSettings();
    chartSettingsPending[key] = !chartSettingsPending[key];
    renderChartSettingsModal();
    return !!chartSettingsPending[key];
  }

  function toggleChartSettingInfo(key) {
    chartSettingsInfoHidden[key] = !chartSettingsInfoHidden[key];
    renderChartSettingsModal();
    return !chartSettingsInfoHidden[key];
  }

  function resetChartSettingsPending() {
    chartSettingsPending = defaultChartSettings();
    renderChartSettingsModal();
    return getChartSettingsPending();
  }

  function confirmChartSettings() {
    if (chartSettingsPending) chartSettings = normalizeChartSettings(chartSettingsPending);
    saveChartSettings();
    closeChartSettings();
    applyChartSettings();
    return getChartSettings();
  }

  function renderChartControlsVisibility() {
    var ctl = document.getElementById('chartControls');
    if (!ctl) return false;
    var on = isChartSettingOn('bottomControls');
    ctl.classList.toggle('hidden', !on);
    return on;
  }

  /* ============================================================
   * 12-c. 지표 계산 (상단 6종 · 하단 8종 · 설정용)
   * ============================================================ */
  function calcEnvelope(closes, period, pct) {
    var mid = calcSMA(closes, period);
    var n = closes.length;
    var upper = new Array(n).fill(null), lower = new Array(n).fill(null);
    for (var i = 0; i < n; i++) {
      if (mid[i] == null) continue;
      upper[i] = mid[i] * (1 + pct);
      lower[i] = mid[i] * (1 - pct);
    }
    return { mid: mid, upper: upper, lower: lower };
  }

  function calcIchimoku(candles) {
    var n = candles.length;
    function midRange(period) {
      var out = new Array(n).fill(null);
      for (var i = period - 1; i < n; i++) {
        var hh = -Infinity, ll = Infinity;
        for (var j = i - period + 1; j <= i; j++) {
          if (candles[j].h > hh) hh = candles[j].h;
          if (candles[j].l < ll) ll = candles[j].l;
        }
        out[i] = (hh + ll) / 2;
      }
      return out;
    }
    var tenkan = midRange(9);
    var kijun = midRange(26);
    var spanB = midRange(52);
    var spanA = new Array(n).fill(null);
    for (var i = 0; i < n; i++) {
      if (tenkan[i] != null && kijun[i] != null) spanA[i] = (tenkan[i] + kijun[i]) / 2;
    }
    return { tenkan: tenkan, kijun: kijun, spanA: spanA, spanB: spanB, shift: 26 };
  }

  function calcPSAR(candles, step, maxAf) {
    var n = candles.length;
    var sarOut = new Array(n).fill(null), trend = new Array(n).fill(1);
    if (!n) return { sar: sarOut, trend: trend };
    step = step || 0.02; maxAf = maxAf || 0.2;
    var up = n > 1 ? candles[1].c >= candles[0].c : true;
    var af = step;
    var ep = up ? candles[0].h : candles[0].l;
    var sar = up ? candles[0].l : candles[0].h;
    sarOut[0] = sar; trend[0] = up ? 1 : -1;
    for (var i = 1; i < n; i++) {
      sar = sar + af * (ep - sar);
      var c = candles[i];
      if (up) {
        if (c.l < sar) {
          up = false; sar = ep; ep = c.l; af = step;
        } else {
          if (c.h > ep) { ep = c.h; af = Math.min(maxAf, af + step); }
          sar = Math.min(sar, candles[i - 1].l, i >= 2 ? candles[i - 2].l : candles[i - 1].l);
        }
      } else {
        if (c.h > sar) {
          up = true; sar = ep; ep = c.h; af = step;
        } else {
          if (c.l < ep) { ep = c.l; af = Math.min(maxAf, af + step); }
          sar = Math.max(sar, candles[i - 1].h, i >= 2 ? candles[i - 2].h : candles[i - 1].h);
        }
      }
      sarOut[i] = sar;
      trend[i] = up ? 1 : -1;
    }
    return { sar: sarOut, trend: trend };
  }

  function calcOBV(candles) {
    var n = candles.length;
    var out = new Array(n).fill(null);
    if (!n) return out;
    var v = 0;
    out[0] = 0;
    for (var i = 1; i < n; i++) {
      var vol = candles[i].v || 0;
      if (candles[i].c > candles[i - 1].c) v += vol;
      else if (candles[i].c < candles[i - 1].c) v -= vol;
      out[i] = v;
    }
    return out;
  }

  function calcStochastic(candles, kP, dP) {
    kP = kP || 14; dP = dP || 3;
    var n = candles.length;
    var rawK = new Array(n).fill(null);
    for (var i = kP - 1; i < n; i++) {
      var hh = -Infinity, ll = Infinity;
      for (var j = i - kP + 1; j <= i; j++) {
        if (candles[j].h > hh) hh = candles[j].h;
        if (candles[j].l < ll) ll = candles[j].l;
      }
      rawK[i] = hh === ll ? 50 : (candles[i].c - ll) / (hh - ll) * 100;
    }
    function smaNull(arr, p) {
      var out = new Array(arr.length).fill(null);
      for (var i = 0; i < arr.length; i++) {
        var s = 0, ok = true;
        for (var j = i - p + 1; j <= i; j++) {
          if (j < 0 || arr[j] == null) { ok = false; break; }
          s += arr[j];
        }
        if (ok) out[i] = s / p;
      }
      return out;
    }
    var k = smaNull(rawK, 3);
    var d = smaNull(k, dP);
    return { k: k, d: d };
  }

  function calcCCI(candles, p) {
    p = p || 20;
    var n = candles.length;
    var tp = candles.map(function (c) { return (c.h + c.l + c.c) / 3; });
    var sma = calcSMA(tp, p);
    var out = new Array(n).fill(null);
    for (var i = p - 1; i < n; i++) {
      if (sma[i] == null) continue;
      var md = 0;
      for (var j = i - p + 1; j <= i; j++) md += Math.abs(tp[j] - sma[i]);
      md /= p;
      out[i] = md === 0 ? 0 : (tp[i] - sma[i]) / (0.015 * md);
    }
    return out;
  }

  function calcDMI(candles, p) {
    p = p || 14;
    var n = candles.length;
    var plusDI = new Array(n).fill(null), minusDI = new Array(n).fill(null), adx = new Array(n).fill(null);
    if (n < 2) return { plusDI: plusDI, minusDI: minusDI, adx: adx };
    var tr = new Array(n).fill(0), pdm = new Array(n).fill(0), mdm = new Array(n).fill(0);
    for (var i = 1; i < n; i++) {
      var c = candles[i], pc = candles[i - 1];
      var upMove = c.h - pc.h, downMove = pc.l - c.l;
      pdm[i] = (upMove > downMove && upMove > 0) ? upMove : 0;
      mdm[i] = (downMove > upMove && downMove > 0) ? downMove : 0;
      tr[i] = Math.max(c.h - c.l, Math.abs(c.h - pc.c), Math.abs(c.l - pc.c));
    }
    var trS = 0, pdmS = 0, mdmS = 0;
    var dx = new Array(n).fill(null);
    for (var i = 1; i < n; i++) {
      if (i === p) {
        for (var j = 1; j <= p; j++) { trS += tr[j]; pdmS += pdm[j]; mdmS += mdm[j]; }
      } else if (i > p) {
        trS = trS - trS / p + tr[i];
        pdmS = pdmS - pdmS / p + pdm[i];
        mdmS = mdmS - mdmS / p + mdm[i];
      } else continue;
      plusDI[i] = trS === 0 ? 0 : pdmS / trS * 100;
      minusDI[i] = trS === 0 ? 0 : mdmS / trS * 100;
      var sumDI = plusDI[i] + minusDI[i];
      dx[i] = sumDI === 0 ? 0 : Math.abs(plusDI[i] - minusDI[i]) / sumDI * 100;
    }
    var firstAdxIdx = p + p - 1;
    if (firstAdxIdx < n) {
      var s = 0;
      for (var i = p; i <= firstAdxIdx; i++) s += dx[i];
      adx[firstAdxIdx] = s / p;
      for (var i = firstAdxIdx + 1; i < n; i++) adx[i] = (adx[i - 1] * (p - 1) + dx[i]) / p;
    }
    return { plusDI: plusDI, minusDI: minusDI, adx: adx };
  }

  function calcWilliamsR(candles, p) {
    p = p || 14;
    var n = candles.length;
    var out = new Array(n).fill(null);
    for (var i = p - 1; i < n; i++) {
      var hh = -Infinity, ll = Infinity;
      for (var j = i - p + 1; j <= i; j++) {
        if (candles[j].h > hh) hh = candles[j].h;
        if (candles[j].l < ll) ll = candles[j].l;
      }
      out[i] = hh === ll ? -50 : (hh - candles[i].c) / (hh - ll) * -100;
    }
    return out;
  }

  function calcVolumeProfile(candles, start, end, bins) {
    bins = bins || 12;
    var hi = -Infinity, lo = Infinity;
    for (var i = start; i < end; i++) {
      var c = candles[i];
      if (c.h > hi) hi = c.h;
      if (c.l < lo) lo = c.l;
    }
    if (!isFinite(hi) || !isFinite(lo) || hi <= lo) return null;
    var arr = new Array(bins).fill(0);
    for (var i = start; i < end; i++) {
      var cc = candles[i];
      var tp = (cc.h + cc.l + cc.c) / 3;
      var k = Math.floor((tp - lo) / (hi - lo) * bins);
      if (k < 0) k = 0;
      if (k >= bins) k = bins - 1;
      arr[k] += (cc.v || 0);
    }
    var max = 0;
    for (var i = 0; i < bins; i++) if (arr[i] > max) max = arr[i];
    return { lo: lo, hi: hi, bins: arr, max: max };
  }

  function computeChartIndicators(candles) {
    var closes = candles.map(function (c) { return c.c; });
    var vols = candles.map(function (c) { return c.v || 0; });
    return {
      bb: calcBB(closes, 20, 2),
      env: calcEnvelope(closes, 20, 0.10),
      ichimoku: calcIchimoku(candles),
      psar: calcPSAR(candles, 0.02, 0.2),
      rsi: calcRSI(closes, 14),
      macd: calcMACD(closes, 12, 26, 9),
      obv: calcOBV(candles),
      stoch: calcStochastic(candles, 14, 3),
      cci: calcCCI(candles, 20),
      dmi: calcDMI(candles, 14),
      williamsR: calcWilliamsR(candles, 14),
      volMa5: calcSMA(vols, 5),
      volMa20: calcSMA(vols, 20)
    };
  }

  /* ---------- 시장 시간 · 봉 카운트다운 ---------- */
  function pad2(n) { n = Math.floor(Number(n) || 0); return (n < 10 ? '0' : '') + n; }

  function kstTimeParts(ms) {
    var d = new Date(ms + 9 * 3600000);
    return {
      y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
      hh: d.getUTCHours(), mm: d.getUTCMinutes(), ss: d.getUTCSeconds(), dow: d.getUTCDay(),
      secOfDay: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds()
    };
  }

  function nthSundayUtcMs(y, monthIdx, n) {
    var firstDow = new Date(Date.UTC(y, monthIdx, 1)).getUTCDay();
    var day = 1 + ((7 - firstDow) % 7) + (n - 1) * 7;
    return Date.UTC(y, monthIdx, day, 0, 0, 0);
  }

  function isUsEasternDst(ms) {
    var y = new Date(ms + 9 * 3600000).getUTCFullYear();
    var start = nthSundayUtcMs(y, 2, 2) + 7 * 3600000;   // 3월 둘째 일요일 02:00 EST = 07:00 UTC
    var end = nthSundayUtcMs(y, 10, 1) + 6 * 3600000;    // 11월 첫째 일요일 02:00 EDT = 06:00 UTC
    return ms >= start && ms < end;
  }

  function etTimeParts(ms) {
    var offsetH = isUsEasternDst(ms) ? -4 : -5;
    var d = new Date(ms + offsetH * 3600000);
    return {
      y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
      hh: d.getUTCHours(), mm: d.getUTCMinutes(), ss: d.getUTCSeconds(), dow: d.getUTCDay(),
      secOfDay: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds()
    };
  }

  // v1.7.2: 해당 시장의 현지 시간이 주말(토·일)인지 — 한국장은 KST, 미국장은 미국 동부시간 기준
  function isMarketWeekend(market, nowMs) {
    nowMs = nowMs == null ? Date.now() : nowMs;
    var p = (market === 'US') ? etTimeParts(nowMs) : kstTimeParts(nowMs);
    return p.dow === 0 || p.dow === 6;
  }

  function marketSessionInfo(nowMs, usFlag) {
    nowMs = nowMs == null ? Date.now() : nowMs;
    var us = usFlag == null ? isUS() : !!usFlag;
    var p = us ? etTimeParts(nowMs) : kstTimeParts(nowMs);
    var openSec = us ? (9 * 3600 + 30 * 60) : (9 * 3600);
    var closeSec = us ? (16 * 3600) : (15 * 3600 + 30 * 60);
    var weekday = p.dow >= 1 && p.dow <= 5;
    var status = !weekday ? 'closed' : (p.secOfDay < openSec ? 'pre' : (p.secOfDay < closeSec ? 'open' : 'closed'));
    return { us: us, status: status, weekday: weekday, secOfDay: p.secOfDay, parts: p, openSec: openSec, closeSec: closeSec };
  }

  function chartCountdownInfo(nowMs, usFlag) {
    nowMs = nowMs == null ? Date.now() : nowMs;
    var us = usFlag == null ? isUS() : !!usFlag;
    var sess = marketSessionInfo(nowMs, us);
    var tf = chartState ? chartState.tf : currentTf;
    if (sess.status === 'closed') return { status: 'closed', text: '장마감', seconds: 0 };
    if (sess.status === 'pre') {
      var pre = sess.openSec - sess.secOfDay;
      return {
        status: 'pre',
        text: '장 시작까지 ' + pad2(Math.floor(pre / 3600)) + ':' + pad2(Math.floor((pre % 3600) / 60)) + ':' + pad2(pre % 60),
        seconds: pre
      };
    }
    var cfgTf = TF_CONFIG[tf];
    if (cfgTf && cfgTf.intraday) {
      var barSec = (cfgTf.barMin || 1) * 60;
      var secLeft = barSec - ((sess.parts.mm * 60 + sess.parts.ss) % barSec);
      var cdTxt = secLeft >= 60 ? (Math.floor(secLeft / 60) + '분 ' + (secLeft % 60) + '초') : (secLeft + '초');
      return { status: 'open', text: '봉 마감까지 ' + cdTxt, seconds: secLeft };
    }
    var left = Math.max(0, sess.closeSec - sess.secOfDay);
    return {
      status: 'open',
      text: '봉 마감까지 ' + pad2(Math.floor(left / 3600)) + ':' + pad2(Math.floor((left % 3600) / 60)) + ':' + pad2(left % 60),
      seconds: left
    };
  }

  /* ---------- 차트 보기 범위 (줌 · 이동 · 전체보기) ---------- */
  function chartMinBars() { return 8; }

  function applyChartView(start, end) {
    var st = chartState;
    if (!st || !st.candles.length) return null;
    var len = st.candles.length;
    start = Math.max(0, Math.min(len - 1, Math.round(start)));
    end = Math.max(start + 1, Math.min(len, Math.round(end)));
    st.start = start; st.end = end;
    drawChart();
    updateChartInfo(null);
    return { start: start, end: end, total: len };
  }

  function chartZoomBy(mult) {
    var st = chartState;
    if (!st || !st.candles.length) return null;
    return chartZoomAt(mult, (st.start + st.end) / 2);
  }

  /* v1.7.0: 핀치 줌 기준점(초점) 보정 — focusIdx(봉 좌표)가 화면 같은 X 위치에 남도록 확대·축소 */
  function chartZoomAt(mult, focusIdx) {
    var st = chartState;
    if (!st || !st.candles.length) return null;
    var len = st.candles.length, N = st.end - st.start;
    var newN = Math.max(chartMinBars(), Math.min(len, Math.round(N * mult)));
    if (newN === N) return { start: st.start, end: st.end, total: len };
    var anchor = focusIdx;
    if (anchor == null || !isFinite(anchor)) anchor = (st.start + st.end) / 2;
    anchor = Math.max(st.start, Math.min(st.end, anchor));
    var ratio = (anchor - st.start) / Math.max(1, N);
    var newStart = Math.round(anchor - ratio * newN);
    if (newStart < 0) newStart = 0;
    if (newStart + newN > len) newStart = len - newN;
    return applyChartView(newStart, newStart + newN);
  }

  /* v1.7.0: 기본 보기(현재 타임프레임의 기본 봉 수, 보통 최근 60봉)로 리셋 — 더블탭 */
  function chartDefaultView() {
    var st = chartState;
    if (!st || !st.candles.length) return null;
    var len = st.candles.length;
    var n = Math.min(len, (TF_CONFIG[st.tf] && TF_CONFIG[st.tf].visible) || 60);
    st.cross = null;
    return applyChartView(len - n, len);
  }
  function chartZoomIn() { return chartZoomBy(0.8); }
  function chartZoomOut() { return chartZoomBy(1.25); }

  function chartPanBy(dir) {
    var st = chartState;
    if (!st || !st.candles.length) return null;
    var len = st.candles.length, N = st.end - st.start;
    if (N >= len) return { start: st.start, end: st.end, total: len };
    var delta = Math.max(1, Math.round(N * 0.2)) * (dir < 0 ? -1 : 1);
    var start = st.start + delta;
    if (start < 0) start = 0;
    if (start + N > len) start = len - N;
    return applyChartView(start, start + N);
  }
  function chartShiftLeft() { return chartPanBy(-1); }
  function chartShiftRight() { return chartPanBy(1); }

  function chartResetView() {
    var st = chartState;
    if (!st || !st.candles.length) return null;
    var len = st.candles.length;
    if (st.start === 0 && st.end === len) {
      var n = Math.min(len, (TF_CONFIG[st.tf] && TF_CONFIG[st.tf].visible) || 60);
      return applyChartView(len - n, len);
    }
    return applyChartView(0, len);
  }

  /* ---------- 거래내역 → 차트 마커 매칭 ---------- */
  function findCandleIndexForTrade(candles, rec, tf) {
    if (!rec || !rec.ts) return null;
    var us = rec.market === 'us';
    var p = us ? etTimeParts(Number(rec.ts)) : kstTimeParts(Number(rec.ts));
    var dateKey = p.y + pad2(p.m) + pad2(p.d);
    if (isIntradayTf(tf)) {
      var minuteKey = Number(dateKey + pad2(p.hh) + pad2(p.mm));
      var best = null, bestDiff = Infinity;
      for (var i = 0; i < candles.length; i++) {
        var t = String(candles[i].t || '');
        if (t.length < 12) continue;
        if (t.slice(0, 8) !== dateKey) continue;
        var diff = Math.abs(Number(t.slice(0, 12)) - minuteKey);
        if (diff < bestDiff) { bestDiff = diff; best = i; }
      }
      return best;
    }
    var exact = null, before = null;
    for (var i = 0; i < candles.length; i++) {
      var t = String(candles[i].t || '');
      if (t.length < 8) continue;
      var dk = t.slice(0, 8);
      if (dk === dateKey) exact = i;
      if (dk <= dateKey) before = i;
    }
    if (exact != null) return exact;
    return before;
  }

  function chartTradeMarkers(st) {
    var out = [];
    if (!st || !st.candles || !st.candles.length) return out;
    var code = String(st.code || '').toUpperCase();
    var hist = paperHistory || [];
    for (var k = 0; k < hist.length; k++) {
      var r = hist[k];
      if (!r || String(r.code || '').toUpperCase() !== code) continue;
      var idx = findCandleIndexForTrade(st.candles, r, st.tf);
      if (idx == null || idx < st.start || idx >= st.end) continue;
      var price = r.priceLocal != null ? Number(r.priceLocal) : Number(r.priceKrw);
      if (!isFinite(price)) continue;
      out.push({ index: idx, side: r.side === 'sell' ? 'sell' : 'buy', price: price, qty: r.qty });
    }
    return out;
  }

  function prepareChart(code, tf, candles, opts) {
    var cfg = TF_CONFIG[tf];
    var closes = candles.map(function (c) { return c.c; });
    var ma = {};
    if (cfg.ma.length) {
      cfg.ma.forEach(function (p) { ma[p] = calcSMA(closes, p); });
    }
    var prev = chartState;
    var sameSeries = !!(prev && prev.code === code && prev.tf === tf && opts && opts.preserveView);
    var len = candles.length;
    var defaultN = Math.min(len, cfg.visible);
    var start = Math.max(0, len - defaultN), end = len;
    if (sameSeries && prev.candles && prev.candles.length) {
      var prevLen = prev.candles.length;
      var viewN = Math.min(len, Math.max(1, prev.end - prev.start));
      var rightGap = Math.max(0, prevLen - prev.end);
      end = Math.max(1, Math.min(len, len - rightGap));
      start = Math.max(0, end - viewN);
      if (end <= start) { end = len; start = Math.max(0, len - viewN); }
    }
    var levels = null;
    if (tf === 'day') {
      var e = dailyCache[code];
      if (e && e.analysis && e.analysis.ok) levels = computeLevels(candles, e.analysis.indicators);
    }
    var inds = computeChartIndicators(candles);
    chartState = {
      code: code, tf: tf, candles: candles, ma: ma, start: start, end: end, cross: null, geo: null,
      line: minuteChartIsLine(tf), levels: levels, inds: inds,   // 📈 v2.2.0: 분봉은 저장된 표시 방식(기본 캔들)
      nowOverride: sameSeries ? prev.nowOverride : null,
      renderInfo: null
    };
    drawChart();
    updateLevelsLegend();
  }

  function updateLevelsLegend() {
    var el = document.getElementById('levelsLegend');
    if (!el) return;
    var st = chartState;
    if (!st || st.tf !== 'day' || !st.levels) { el.innerHTML = ''; return; }
    el.innerHTML =
      '<span class="lg" style="color:#FF9F43"><i></i>매도 타점 · 저항선</span>' +
      '<span class="lg" style="color:#22C55E"><i></i>매수 타점 · 지지선</span>' +
      '<span class="lg" style="color:#A78BFA"><i></i>손절 기준</span>';
  }

  function levelLineItems(lv) {
    if (!lv) return [];
    return [
      { price: lv.sell.t2.price, text: '매도2·저항2 ' + fmtChartVal(lv.sell.t2.price), color: '#FF9F43', strong: false },
      { price: lv.sell.t1.price, text: '매도1·저항1 ' + fmtChartVal(lv.sell.t1.price), color: '#FF9F43', strong: true },
      { price: lv.buy.t1.price, text: '매수1·지지1 ' + fmtChartVal(lv.buy.t1.price), color: '#22C55E', strong: true },
      { price: lv.buy.t2.price, text: '매수2·지지2 ' + fmtChartVal(lv.buy.t2.price), color: '#22C55E', strong: false },
      { price: lv.sell.stop.price, text: '손절 ' + fmtChartVal(lv.sell.stop.price), color: '#A78BFA', strong: true }
    ];
  }

  /* ============================================================
   * 12-d. 차트 그리기 (캔버스 · 상단지표 · 하단지표 스택 · 설정 반영)
   * ============================================================ */
  function drawBottomIndicator(ctx, key, plotL, plotR, top, bot, st, C, lightTheme) {
    var candles = st.candles, start = st.start, end = st.end, ind = st.inds;
    var N = Math.max(1, end - start);
    var step = (plotR - plotL) / N;
    var xOf = function (i) { return plotL + (i - start + 0.5) * step; };
    var h = bot - top;
    var colA = lightTheme ? '#2563EB' : '#4C8DFF';
    var colB = lightTheme ? '#D97706' : '#F59E0B';
    var colC = lightTheme ? '#7C3AED' : '#C084FC';
    var guide = lightTheme ? '#CBD5E1' : '#2A3442';
    var barW = Math.max(1, step * 0.62);
    var label = '';

    function drawLine(arrFn, color, width) {
      ctx.save();
      ctx.beginPath();
      var started = false;
      for (var i = start; i < end; i++) {
        var v = arrFn(i);
        if (v == null || !isFinite(v)) { started = false; continue; }
        var px = xOf(i), py = yOf(v);
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width || 1.2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }
    function guideLine(val, text) {
      var gy = Math.round(yOf(val)) + 0.5;
      ctx.save();
      ctx.strokeStyle = guide;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(plotL, gy);
      ctx.lineTo(plotR, gy);
      ctx.stroke();
      ctx.restore();
      if (text) {
        ctx.fillStyle = C.text;
        ctx.font = '8.5px sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, plotR - 1, gy - 6);
      }
    }
    function rangeOf(arrays) {
      var mn = Infinity, mx = -Infinity;
      arrays.forEach(function (arr) {
        for (var i = start; i < end; i++) {
          var v = arr ? arr[i] : null;
          if (v == null || !isFinite(v)) continue;
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      });
      if (!isFinite(mn) || !isFinite(mx)) return { mn: 0, mx: 1 };
      if (mn === mx) { mn -= 1; mx += 1; }
      return { mn: mn, mx: mx };
    }
    var yOf = function (v) { return top + (1 - (v - curMin) / (curMax - curMin)) * h; };
    var curMin = 0, curMax = 1;

    if (key === 'volume') {
      var vMax = 0;
      for (var i = start; i < end; i++) {
        var vv = candles[i].v || 0;
        if (vv > vMax) vMax = vv;
      }
      curMin = 0; curMax = vMax > 0 ? vMax : 1;
      for (var i = start; i < end; i++) {
        var cv = candles[i];
        ctx.fillStyle = cv.c >= cv.o ? 'rgba(240,68,82,0.42)' : 'rgba(49,130,246,0.42)';
        var vx = xOf(i);
        var vy = yOf(cv.v || 0);
        if (bot - vy >= 0.5) ctx.fillRect(vx - barW / 2, vy, barW, bot - vy);
      }
      if (isChartSettingOn('volumeMA')) {
        drawLine(function (i) { return ind.volMa5[i]; }, colB, 1.2);
        drawLine(function (i) { return ind.volMa20[i]; }, colA, 1.2);
        label = '거래량 · MA5(주황) MA20(파랑)';
      } else {
        label = '거래량';
      }
    } else if (key === 'rsi') {
      curMin = 0; curMax = 100;
      guideLine(70, '70');
      guideLine(30, '30');
      drawLine(function (i) { return ind.rsi[i]; }, colC, 1.4);
      var lastRsi = ind.rsi[end - 1];
      label = 'RSI(14)' + (lastRsi != null ? ' ' + lastRsi.toFixed(1) : '');
    } else if (key === 'macd') {
      var r = rangeOf([ind.macd.line, ind.macd.signal, ind.macd.hist]);
      curMin = Math.min(r.mn, 0); curMax = Math.max(r.mx, 0);
      if (curMax === curMin) { curMax += 1; curMin -= 1; }
      var zeroY = Math.round(yOf(0)) + 0.5;
      ctx.save();
      ctx.strokeStyle = guide;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(plotL, zeroY);
      ctx.lineTo(plotR, zeroY);
      ctx.stroke();
      ctx.restore();
      for (var i = start; i < end; i++) {
        var hv = ind.macd.hist[i];
        if (hv == null) continue;
        var hx = xOf(i);
        var hy = yOf(hv);
        ctx.fillStyle = hv >= 0 ? 'rgba(240,68,82,0.55)' : 'rgba(49,130,246,0.55)';
        var topY = Math.min(zeroY, hy), hh = Math.max(1, Math.abs(hy - zeroY));
        ctx.fillRect(hx - barW / 2, topY, barW, hh);
      }
      drawLine(function (i) { return ind.macd.line[i]; }, colA, 1.3);
      drawLine(function (i) { return ind.macd.signal[i]; }, colB, 1.2);
      label = 'MACD(12,26,9)';
    } else if (key === 'obv') {
      var r3 = rangeOf([ind.obv]);
      curMin = r3.mn; curMax = r3.mx;
      drawLine(function (i) { return ind.obv[i]; }, colC, 1.4);
      label = 'OBV';
    } else if (key === 'stoch') {
      curMin = 0; curMax = 100;
      guideLine(80, '80');
      guideLine(20, '20');
      drawLine(function (i) { return ind.stoch.k[i]; }, colA, 1.3);
      drawLine(function (i) { return ind.stoch.d[i]; }, colB, 1.2);
      label = '스토캐스틱 (14,3,3)';
    } else if (key === 'cci') {
      var r4 = rangeOf([ind.cci]);
      curMin = Math.min(r4.mn, -100); curMax = Math.max(r4.mx, 100);
      if (curMax === curMin) { curMax += 1; curMin -= 1; }
      guideLine(100, '+100');
      guideLine(-100, '-100');
      guideLine(0, '');
      drawLine(function (i) { return ind.cci[i]; }, colC, 1.4);
      label = 'CCI(20)';
    } else if (key === 'dmi') {
      var r5 = rangeOf([ind.dmi.plusDI, ind.dmi.minusDI, ind.dmi.adx]);
      curMin = Math.min(0, r5.mn); curMax = Math.max(r5.mx, 10);
      drawLine(function (i) { return ind.dmi.plusDI[i]; }, C.up, 1.3);
      drawLine(function (i) { return ind.dmi.minusDI[i]; }, C.down, 1.3);
      drawLine(function (i) { return ind.dmi.adx[i]; }, colC, 1.3);
      label = 'DMI (14) +DI 빨강 · -DI 파랑 · ADX 보라';
    } else if (key === 'williamsR') {
      curMin = -100; curMax = 0;
      guideLine(-20, '-20');
      guideLine(-80, '-80');
      drawLine(function (i) { return ind.williamsR[i]; }, colC, 1.4);
      var lastW = ind.williamsR[end - 1];
      label = '윌리엄스 %R(14)' + (lastW != null ? ' ' + lastW.toFixed(1) : '');
    }

    // 패널 제목
    ctx.fillStyle = C.text;
    ctx.font = '9px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(label || key, plotL + 2, top + 2);
    ctx.textBaseline = 'middle';
  }

  function drawChart() {
    var canvas = document.getElementById('chart');
    var st = chartState;
    if (!canvas) return;
    var wrap = document.getElementById('chartWrap');
    var W = Math.max(240, Math.floor(wrap.clientWidth || (wrap.getBoundingClientRect ? wrap.getBoundingClientRect().width : 320)));
    var S = getChartSettings();
    var on = function (k) { return !!S[k]; };
    var subOrder = CHART_SETTING_DEFS.bottom.map(function (d) { return d.key; }).filter(function (k) { return on(k); });
    var subCount = subOrder.length;
    var padT = 10, priceH = 196, subGap = 6, subH = 52;
    var priceTop = padT, priceBot = priceTop + priceH;
    var H;
    if (subCount > 0) H = priceBot + subCount * (subGap + subH) + 44;
    else H = priceBot + 44;
    var dateY = H - 22;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!st || !st.candles.length) return;

    var lightTheme = isLightTheme();
    var C = lightTheme
      ? { grid: '#E5E8EB', text: '#6B7684', up: '#F04452', down: '#3182F6', flat: '#8B95A1' }
      : { grid: '#222B38', text: '#7F8B99', up: '#F04452', down: '#3182F6', flat: '#909BA8' };

    var candles = st.candles, start = st.start, end = st.end, N = end - start;
    var padL = 8, padR = 58;
    var plotL = padL, plotR = W - padR, plotW = Math.max(40, plotR - plotL);
    var step = plotW / Math.max(1, N);
    var xOf = function (i) { return plotL + (i - start + 0.5) * step; };
    var ind = st.inds || (st.inds = computeChartIndicators(candles));
    var maKeys = Object.keys(st.ma);
    var ichi = ind.ichimoku;
    var ichiShift = ichi.shift || 26;

    // ------ 가격 범위 ------
    var pMin = Infinity, pMax = -Infinity;
    var i, k;
    for (i = start; i < end; i++) {
      var cc = candles[i];
      if (cc.l < pMin) pMin = cc.l;
      if (cc.h > pMax) pMax = cc.h;
    }
    if (on('ma')) {
      maKeys.forEach(function (p) {
        var arr = st.ma[p];
        for (var q = start; q < end; q++) {
          var v = arr[q];
          if (v != null) { if (v < pMin) pMin = v; if (v > pMax) pMax = v; }
        }
      });
    }
    function rangeArr(arr, shiftBack) {
      if (!arr) return;
      var sh = shiftBack || 0;
      for (var q = start; q < end; q++) {
        var idx = q - sh;
        if (idx < 0) continue;
        var v = arr[idx];
        if (v != null && isFinite(v)) { if (v < pMin) pMin = v; if (v > pMax) pMax = v; }
      }
    }
    if (on('bb')) { rangeArr(ind.bb.upper); rangeArr(ind.bb.lower); }
    if (on('envelope')) { rangeArr(ind.env.upper); rangeArr(ind.env.lower); }
    if (on('ichimoku')) {
      rangeArr(ichi.tenkan); rangeArr(ichi.kijun);
      rangeArr(ichi.spanA, ichiShift); rangeArr(ichi.spanB, ichiShift);
    }
    if (on('psar')) { for (i = start; i < end; i++) { var sv = ind.psar.sar[i]; if (sv != null) { if (sv < pMin) pMin = sv; if (sv > pMax) pMax = sv; } } }
    var holdingForAvg = (on('myAvg') && currentCode && st.code === currentCode) ? findHolding(st.code) : null;
    var holdingAvg = holdingAvgPrice(holdingForAvg);
    if (holdingForAvg && holdingAvg != null) {
      if (holdingAvg < pMin) pMin = holdingAvg;
      if (holdingAvg > pMax) pMax = holdingAvg;
    }
    if (st.levels) {
      levelLineItems(st.levels).forEach(function (it) {
        if (it.price != null && isFinite(it.price)) {
          if (it.price < pMin) pMin = it.price;
          if (it.price > pMax) pMax = it.price;
        }
      });
    }
    if (!isFinite(pMin) || !isFinite(pMax)) return;
    if (pMax === pMin) { pMax = pMin * 1.01 + 1; pMin = pMin * 0.99 - 1; }
    var padP = (pMax - pMin) * 0.05;
    pMin -= padP; pMax += padP;
    var useLog = on('logScale') && pMin > 0;
    var lnMin = useLog ? Math.log(pMin) : 0, lnMax = useLog ? Math.log(pMax) : 1;
    var yOf = function (p) {
      if (useLog && p > 0) return priceTop + (lnMax - Math.log(p)) / (lnMax - lnMin) * priceH;
      return priceTop + (pMax - p) / (pMax - pMin) * priceH;
    };
    var priceAtFrac = function (f) {
      if (useLog) return Math.exp(lnMax - (lnMax - lnMin) * f);
      return pMax - (pMax - pMin) * f;
    };
    var subTex = subCount ? subOrder.map(function (key, idx) {
      var top = priceBot + subGap + idx * (subGap + subH);
      return { key: key, top: top, bot: top + subH };
    }) : [];
    var lastBot = subCount ? subTex[subCount - 1].bot : priceBot;

    st.geo = { W: W, H: H, plotL: plotL, plotR: plotR, plotW: plotW, priceTop: priceTop, priceBot: priceBot, volTop: subCount ? subTex[0].top : priceBot, volBot: subCount ? subTex[0].bot : priceBot, start: start, end: end, N: N, step: step, dateY: dateY };

    var renderInfo = {
      top: { ma: on('ma'), ichimoku: on('ichimoku'), bb: on('bb'), volumeProfile: on('volumeProfile'), envelope: on('envelope'), psar: on('psar') },
      bottom: {}, logScale: useLog, myAvg: { shown: false, price: null }, tradeMarkers: 0,
      volumeMA: on('volumeMA') && on('volume'), highLow: null, countdown: null,
      controls: on('bottomControls'), panels: subTex.slice(), H: H,
      priceTop: priceTop, priceBot: priceBot, start: start, end: end, total: candles.length,
      line: !!st.line
    };
    subOrder.forEach(function (key) { renderInfo.bottom[key] = true; });

    // ------ 그리드 + 가격 라벨 ------
    ctx.font = '10px sans-serif';
    ctx.textBaseline = 'middle';
    for (var g = 0; g <= 4; g++) {
      var gp = priceAtFrac(g / 4);
      var gy = Math.round(yOf(gp)) + 0.5;
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, gy);
      ctx.lineTo(plotR, gy);
      ctx.stroke();
      ctx.fillStyle = C.text;
      ctx.textAlign = 'left';
      ctx.fillText(fmtAxisPrice(gp), plotR + 4, gy);
    }

    // ------ 매물대분석 (배경 가로 막대) ------
    if (on('volumeProfile')) {
      var vp = calcVolumeProfile(candles, start, end, 12);
      if (vp && vp.max > 0) {
        var vpW = plotW * 0.26;
        var binH = vp.hi > vp.lo ? vp.hi - vp.lo : 1;
        for (var b = 0; b < vp.bins.length; b++) {
          if (!vp.bins[b]) continue;
          var bTop = vp.lo + binH * (b + 1) / vp.bins.length;
          var bBot = vp.lo + binH * b / vp.bins.length;
          var y1 = yOf(bTop), y2 = yOf(bBot);
          var bh = Math.max(1, Math.abs(y2 - y1) - 1);
          var bw = Math.max(1, vp.bins[b] / vp.max * vpW);
          ctx.fillStyle = lightTheme ? 'rgba(37,99,235,0.16)' : 'rgba(76,141,255,0.20)';
          ctx.fillRect(plotL, Math.min(y1, y2) + 0.5, bw, bh);
        }
      }
    }

    // ------ 볼린저밴드 음영 ------
    if (on('bb')) {
      var bb = ind.bb;
      ctx.save();
      ctx.beginPath();
      var bbStarted = false;
      for (i = start; i < end; i++) {
        if (bb.upper[i] == null) continue;
        if (!bbStarted) { ctx.moveTo(xOf(i), yOf(bb.upper[i])); bbStarted = true; } else ctx.lineTo(xOf(i), yOf(bb.upper[i]));
      }
      for (i = end - 1; i >= start; i--) {
        if (bb.lower[i] == null) continue;
        ctx.lineTo(xOf(i), yOf(bb.lower[i]));
      }
      if (bbStarted) { ctx.closePath(); ctx.fillStyle = lightTheme ? 'rgba(124,58,237,0.08)' : 'rgba(192,132,252,0.12)'; ctx.fill(); }
      ctx.restore();
    }

    // ------ 일목균형표 구름대 ------
    if (on('ichimoku')) {
      ctx.save();
      var cloudStarted = false;
      ctx.beginPath();
      for (i = start; i < end; i++) {
        var aIdx = i - ichiShift;
        var sa = aIdx >= 0 ? ichi.spanA[aIdx] : null;
        if (sa == null) continue;
        if (!cloudStarted) { ctx.moveTo(xOf(i), yOf(sa)); cloudStarted = true; } else ctx.lineTo(xOf(i), yOf(sa));
      }
      for (i = end - 1; i >= start; i--) {
        var bIdx = i - ichiShift;
        var sb = bIdx >= 0 ? ichi.spanB[bIdx] : null;
        if (sb == null) continue;
        ctx.lineTo(xOf(i), yOf(sb));
      }
      if (cloudStarted) {
        // 상승 구름(선행스팬1 >= 선행스팬2) 초록 / 하락 구름 빨강 (간단히 마지막 값 기준 + 반투명)
        var lastAIdx = end - 1 - ichiShift;
        var aLast = lastAIdx >= 0 ? ichi.spanA[lastAIdx] : null;
        var bLast = lastAIdx >= 0 ? ichi.spanB[lastAIdx] : null;
        var cloudUp = (aLast != null && bLast != null) ? aLast >= bLast : true;
        ctx.closePath();
        ctx.fillStyle = cloudUp
          ? (lightTheme ? 'rgba(34,197,94,0.16)' : 'rgba(34,197,94,0.20)')
          : (lightTheme ? 'rgba(240,68,82,0.14)' : 'rgba(240,68,82,0.20)');
        ctx.fill();
      }
      ctx.restore();
    }

    // ------ 캔들 / 라인 ------
    if (st.line) {
      var firstC = candles[start].c, lastC = candles[end - 1].c;
      var lcol = lastC >= firstC ? C.up : C.down;
      var grad = ctx.createLinearGradient(0, priceTop, 0, priceBot);
      grad.addColorStop(0, lastC >= firstC ? 'rgba(240,68,82,0.30)' : 'rgba(49,130,246,0.30)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.beginPath();
      for (i = start; i < end; i++) {
        var lx = xOf(i), ly = yOf(candles[i].c);
        if (i === start) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
      }
      ctx.lineTo(xOf(end - 1), priceBot);
      ctx.lineTo(xOf(start), priceBot);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.beginPath();
      for (i = start; i < end; i++) {
        var lx2 = xOf(i), ly2 = yOf(candles[i].c);
        if (i === start) ctx.moveTo(lx2, ly2); else ctx.lineTo(lx2, ly2);
      }
      ctx.strokeStyle = lcol;
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.stroke();
    } else {
      var bodyW = Math.max(isIntradayTf(st.tf) ? 2.2 : 1.5, Math.min(14, step * 0.64));   // 📈 v2.2.0: 분봉 캔들은 최소 폭 2.2px
      for (i = start; i < end; i++) {
        var cd = candles[i];
        var col = cd.c === cd.o ? C.flat : (cd.c > cd.o ? C.up : C.down);
        var cx = Math.round(xOf(i)) + 0.5;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, yOf(cd.h));
        ctx.lineTo(cx, yOf(cd.l));
        ctx.stroke();
        var yO = yOf(cd.o), yC = yOf(cd.c);
        var top = Math.min(yO, yC), hh = Math.max(1, Math.abs(yC - yO));
        ctx.fillStyle = col;
        ctx.fillRect(cx - bodyW / 2, top, bodyW, hh);
      }
    }

    function drawArrLine(arr, color, width, shiftBack, dash) {
      ctx.save();
      ctx.beginPath();
      var started = false;
      var sh = shiftBack || 0;
      for (var q = start; q < end; q++) {
        var idx = q - sh;
        if (idx < 0) { started = false; continue; }
        var v = arr ? arr[idx] : null;
        if (v == null || !isFinite(v)) { started = false; continue; }
        var px = xOf(q), py = yOf(v);
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width || 1.3;
      ctx.lineJoin = 'round';
      if (dash) ctx.setLineDash(dash);
      ctx.stroke();
      ctx.restore();
    }

    // ------ 이동평균선 (설정 ON 일 때만) ------
    if (on('ma')) {
      maKeys.forEach(function (p) { drawArrLine(st.ma[p], maColor(p), 1.3); });
    }

    // ------ 볼린저밴드 선 ------
    if (on('bb')) {
      var bbColor = lightTheme ? '#7C3AED' : '#C084FC';
      drawArrLine(ind.bb.upper, bbColor, 1.1);
      drawArrLine(ind.bb.mid, lightTheme ? '#D97706' : '#F59E0B', 1.1);
      drawArrLine(ind.bb.lower, bbColor, 1.1);
    }

    // ------ 엔벨로프 ------
    if (on('envelope')) {
      var envColor = lightTheme ? '#0F8A7A' : '#5EEAD4';
      drawArrLine(ind.env.upper, envColor, 1.15, 0, [4, 3]);
      drawArrLine(ind.env.mid, lightTheme ? '#D97706' : '#F59E0B', 1.1);
      drawArrLine(ind.env.lower, envColor, 1.15, 0, [4, 3]);
    }

    // ------ 일목균형표 선 (전환선·기준선·선행스팬1·선행스팬2) ------
    if (on('ichimoku')) {
      drawArrLine(ichi.tenkan, lightTheme ? '#2563EB' : '#60A5FA', 1.3);
      drawArrLine(ichi.kijun, lightTheme ? '#D97706' : '#F59E0B', 1.3);
      drawArrLine(ichi.spanA, lightTheme ? '#16A34A' : '#4ADE80', 1.15, ichiShift);
      drawArrLine(ichi.spanB, lightTheme ? '#DC2626' : '#F87171', 1.15, ichiShift);
    }

    // ------ 파라볼릭 SAR 도트 ------
    if (on('psar')) {
      for (i = start; i < end; i++) {
        var sarV = ind.psar.sar[i];
        if (sarV == null || !isFinite(sarV)) continue;
        var sxp = xOf(i), syp = yOf(sarV);
        if (syp < priceTop - 2 || syp > priceBot + 2) continue;
        ctx.fillStyle = ind.psar.trend[i] > 0 ? (lightTheme ? '#16A34A' : '#34D399') : (lightTheme ? '#DC2626' : '#F87171');
        ctx.fillRect(sxp - 1.5, syp - 1.5, 3, 3);
      }
    }

    // ------ 매수·매도 타점 / 지지·저항선 / 손절 기준 (일봉) ------
    if (st.levels) {
      var items = levelLineItems(st.levels);
      var placedY = [];
      items.forEach(function (it) {
        var y = yOf(it.price);
        if (y < priceTop - 1 || y > priceBot + 1) return;
        ctx.save();
        ctx.strokeStyle = it.color;
        ctx.globalAlpha = it.strong ? 0.95 : 0.55;
        ctx.lineWidth = it.strong ? 1.3 : 1;
        ctx.setLineDash(it.strong ? [5, 4] : [2, 3]);
        ctx.beginPath();
        ctx.moveTo(plotL, Math.round(y) + 0.5);
        ctx.lineTo(plotR, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.restore();

        ctx.font = (it.strong ? 'bold ' : '') + '9.5px sans-serif';
        var tw = ctx.measureText(it.text).width + 9;
        var ly = y - 8;
        if (ly < priceTop + 1) ly = priceTop + 1;
        if (ly + 15 > priceBot - 1) ly = priceBot - 16;
        var guard = 0;
        while (guard++ < 8) {
          var clash = false;
          for (var q2 = 0; q2 < placedY.length; q2++) {
            if (Math.abs(placedY[q2] - ly) < 15) { clash = true; break; }
          }
          if (!clash) break;
          ly += 15;
          if (ly + 15 > priceBot - 1) { ly = y - 23; break; }
        }
        placedY.push(ly);
        ctx.fillStyle = it.color;
        roundRect(ctx, plotL + 1, ly, tw, 15, 4);
        ctx.fill();
        ctx.fillStyle = '#0B0F14';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.text, plotL + 5, ly + 8);
        ctx.textBaseline = 'middle';
      });
    }

    // ------ 📌 v1.9.0: 내 평단가선 (모의투자 보유 종목 · 국내는 `내 평단 72,500원` · 미국은 `내 평단 $185.20`) ------
    if (holdingForAvg && holdingAvg != null) {
      var avgY = Math.round(yOf(holdingAvg)) + 0.5;
      if (avgY >= priceTop && avgY <= priceBot) {
        ctx.save();
        ctx.strokeStyle = lightTheme ? '#B45309' : '#FBBF24';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(plotL, avgY);
        ctx.lineTo(plotR, avgY);
        ctx.stroke();
        ctx.restore();
        var avgTxt = '내 평단 ' + (holdingForAvg.ccy === 'USD' ? fmtUsd(holdingAvg) : fmtNum(Math.round(holdingAvg)) + '원');
        ctx.font = 'bold 9.5px sans-serif';
        var atw = ctx.measureText(avgTxt).width + 10;
        var alx = plotR - atw - 2;
        ctx.fillStyle = lightTheme ? '#B45309' : '#FBBF24';
        roundRect(ctx, alx, avgY - 16, atw, 15, 4);
        ctx.fill();
        ctx.fillStyle = lightTheme ? '#FFFFFF' : '#0B0F14';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(avgTxt, alx + 5, avgY - 8);
        ctx.textBaseline = 'middle';
        renderInfo.myAvg = { shown: true, price: holdingAvg, label: avgTxt };
      }
    }

    // ------ 구매/판매 표시 (모의투자 거래내역 마커) ------
    if (on('tradeMarkers')) {
      var markers = chartTradeMarkers(st);
      renderInfo.tradeMarkers = markers.length;
      markers.forEach(function (m) {
        var mc = candles[m.index];
        if (!mc) return;
        var mx = Math.round(xOf(m.index)) + 0.5;
        if (m.side === 'buy') {
          var byPos = yOf(mc.l) + 8;
          if (byPos > priceBot - 3) byPos = Math.min(priceBot - 3, yOf(mc.l) + 4);
          ctx.fillStyle = C.up;
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('▲', mx, Math.min(byPos, priceBot - 5));
          ctx.font = '8px sans-serif';
          ctx.fillText(fmtChartVal(m.price), mx, Math.min(byPos + 10, priceBot - 4));
        } else {
          var syPos = yOf(mc.h) - 8;
          if (syPos < priceTop + 4) syPos = Math.max(priceTop + 4, yOf(mc.h) - 4);
          ctx.fillStyle = C.down;
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('▼', mx, Math.max(syPos, priceTop + 5));
          ctx.font = '8px sans-serif';
          ctx.fillText(fmtChartVal(m.price), mx, Math.max(syPos - 10, priceTop + 4));
        }
      });
    }

    // ------ 최고가/최저가 마커 ------
    if (on('highLow')) {
      var hiIdx = start, loIdx = start;
      for (i = start; i < end; i++) {
        if (candles[i].h > candles[hiIdx].h) hiIdx = i;
        if (candles[i].l < candles[loIdx].l) loIdx = i;
      }
      var hiP = candles[hiIdx].h, loP = candles[loIdx].l;
      renderInfo.highLow = { high: hiP, low: loP, highIndex: hiIdx, lowIndex: loIdx };
      var hx0 = xOf(hiIdx), hy0 = yOf(hiP);
      ctx.fillStyle = C.up;
      ctx.fillRect(hx0 - 2, hy0 - 2, 4, 4);
      var hiTxt = '최고 ' + fmtChartVal(hiP);
      ctx.font = 'bold 9px sans-serif';
      var htw = ctx.measureText(hiTxt).width + 8;
      var hlx = Math.min(Math.max(hx0 - htw / 2, plotL + 1), plotR - htw - 1);
      var hly = Math.max(priceTop + 1, hy0 - 17);
      ctx.fillStyle = C.up;
      roundRect(ctx, hlx, hly, htw, 13, 3);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(hiTxt, hlx + 4, hly + 7);
      var lx0 = xOf(loIdx), ly0 = yOf(loP);
      ctx.fillStyle = C.down;
      ctx.fillRect(lx0 - 2, ly0 - 2, 4, 4);
      var loTxt = '최저 ' + fmtChartVal(loP);
      ctx.font = 'bold 9px sans-serif';
      var ltw = ctx.measureText(loTxt).width + 8;
      var llx = Math.min(Math.max(lx0 - ltw / 2, plotL + 1), plotR - ltw - 1);
      var lly = Math.min(priceBot - 14, ly0 + 4);
      ctx.fillStyle = C.down;
      roundRect(ctx, llx, lly, ltw, 13, 3);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(loTxt, llx + 4, lly + 7);
      ctx.textBaseline = 'middle';
    }

    // ------ 봉 카운트다운 배지 ------
    if (on('candleCountdown')) {
      var cdInfo = chartCountdownInfo(st.nowOverride != null ? st.nowOverride : Date.now());
      renderInfo.countdown = cdInfo.text;
      ctx.font = 'bold 9.5px sans-serif';
      var cdTw = ctx.measureText(cdInfo.text).width + 18;
      var cdx = plotR - cdTw - 2;
      var cdy = priceTop + 2;
      ctx.fillStyle = cdInfo.status === 'open'
        ? (lightTheme ? 'rgba(37,99,235,0.92)' : 'rgba(76,141,255,0.92)')
        : (lightTheme ? 'rgba(100,116,139,0.9)' : 'rgba(100,116,139,0.9)');
      roundRect(ctx, cdx, cdy, cdTw, 16, 5);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('⏱ ' + cdInfo.text, cdx + 5, cdy + 8.5);
      ctx.textBaseline = 'middle';
    }

    // ------ 날짜 라벨 (하단 지표들 아래) ------
    ctx.fillStyle = C.text;
    ctx.font = '10px sans-serif';
    ctx.textBaseline = 'middle';
    var labels = [start, Math.floor((start + end - 1) / 2), end - 1];
    labels.forEach(function (idx, kk) {
      var txt = fmtAxisDate(candles[idx].t, st.tf);
      ctx.textAlign = kk === 0 ? 'left' : kk === 2 ? 'right' : 'center';
      var tx = kk === 0 ? plotL : kk === 2 ? plotR : xOf(idx);
      ctx.fillText(txt, tx, dateY);
    });

    // ------ 하단지표 패널 스택 ------
    subTex.forEach(function (p) {
      var top = Math.round(p.top) + 0.5;
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, Math.round(p.bot) + 0.5);
      ctx.lineTo(plotR, Math.round(p.bot) + 0.5);
      ctx.stroke();
      drawBottomIndicator(ctx, p.key, plotL, plotR, p.top, p.bot, st, C, lightTheme);
    });

    // ------ 십자선 ------
    if (st.cross != null && st.cross >= start && st.cross < end) {
      var ci = st.cross;
      var cq = candles[ci];
      var xx = Math.round(xOf(ci)) + 0.5;
      ctx.strokeStyle = lightTheme ? 'rgba(90,100,115,0.7)' : 'rgba(170,184,200,0.75)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xx, priceTop);
      ctx.lineTo(xx, lastBot);
      ctx.stroke();
      var yy = Math.round(yOf(cq.c)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(plotL, yy);
      ctx.lineTo(plotR, yy);
      ctx.stroke();
      ctx.setLineDash([]);
      var tagTxt = fmtChartVal(cq.c);
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = cq.c >= cq.o ? C.up : C.down;
      roundRect(ctx, plotR + 1, yy - 9, padR - 3, 18, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagTxt, plotR + 5, yy + 1);
      var dtxt = fmtCrossDate(cq.t, st.tf);
      ctx.font = '10px sans-serif';
      var dw = ctx.measureText(dtxt).width + 12;
      var dx = Math.min(Math.max(xx - dw / 2, plotL), plotR - dw);
      ctx.fillStyle = lightTheme ? 'rgba(51,61,75,0.96)' : 'rgba(60,72,88,0.98)';
      roundRect(ctx, dx, dateY - 9, dw, 18, 4);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.fillText(dtxt, dx + dw / 2, dateY + 1);
    }

    st.renderInfo = renderInfo;
  }

  function updateChartInfo(idx) {
    var st = chartState;
    var el = document.getElementById('chartInfo');
    var lg = document.getElementById('maLegend');
    if (!st || !st.candles.length) { if (el) el.textContent = ''; if (lg) lg.innerHTML = ''; return; }
    var i = (idx == null) ? st.candles.length - 1 : idx;
    var c = st.candles[i];
    var prev = i > 0 ? st.candles[i - 1].c : null;
    var chg = prev ? (c.c - prev) / prev * 100 : null;
    var parts = [fmtCrossDate(c.t, st.tf)];
    if (st.line) {
      parts.push('종가 ' + fmtMoney(c.c));
    } else {
      parts.push('시 ' + fmtChartVal(c.o));
      parts.push('고 ' + fmtChartVal(c.h));
      parts.push('저 ' + fmtChartVal(c.l));
      parts.push('종 ' + fmtChartVal(c.c));
    }
    if (chg != null) parts.push((chg >= 0 ? '+' : '') + chg.toFixed(2) + '%');
    parts.push('거래량 ' + fmtVolume(c.v));
    el.textContent = parts.join(' · ');
    var keys = Object.keys(st.ma);
    if (keys.length && isChartSettingOn('ma')) {
      lg.innerHTML = keys.map(function (p) {
        return '<span class="lg"><i style="background:' + maColor(p) + '"></i>MA' + p + ' ' +
          (st.ma[p][i] != null ? fmtChartVal(st.ma[p][i]) : '—') + '</span>';
      }).join('');
    } else if (keys.length && st.tf !== 'minute') {
      // 이동평균 설정 OFF → 범례 비움 (차트에도 그리지 않는다)
      lg.innerHTML = '';
    } else if (isIntradayTf(st.tf) && st.line) {
      var tfLabel = (TF_CONFIG[st.tf] && TF_CONFIG[st.tf].label) || '분';
      lg.innerHTML = '<span class="lg"><i style="background:#4C8DFF"></i>' + esc(tfLabel) + ' 종가 라인 (최근 ' + (st.end - st.start) + '봉)</span>';
    } else {
      lg.innerHTML = '';
    }
  }

  function setupChartTouch() {
    var canvas = document.getElementById('chart');
    if (!canvas) return;
    var CHART_LONG_PRESS_MS = 220;   // v1.7.0: 길게 누르기 → 십자선
    var CHART_DOUBLE_TAP_MS = 300;   // v1.7.0: 더블탭 → 기본 줌 리셋
    var CHART_TAP_SLOP_PX = 24;
    var CHART_PAN_START_PX = 8;
    var gs = {
      mode: null, startX: 0, startY: 0, moved: false, longPressed: false,
      longTimer: null, panStart: 0, panN: 0, step: 1,
      pinchDist0: 0, pinchN: 0, anchor: 0, ratio: 0.5,
      lastTapTime: 0, lastTapX: 0, lastTapY: 0
    };
    var canvasLeft = function () {
      var r = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
      return r ? r.left : 0;
    };
    var fromEvent = function (e) {
      var st = chartState;
      if (!st || !st.geo) return;
      var x = e.clientX - canvasLeft();
      var g = st.geo;
      var idx = Math.floor((x - g.plotL) / g.step) + g.start;
      idx = Math.max(g.start, Math.min(g.end - 1, idx));
      if (st.cross !== idx) {
        st.cross = idx;
        drawChart();
        updateChartInfo(idx);
      }
    };
    var focusFromClientX = function (clientX) {
      var st = chartState;
      if (!st || !st.geo) return null;
      var x = clientX - canvasLeft();
      var g = st.geo;
      return st.start + (x - g.plotL) / Math.max(0.0001, g.step);
    };
    var cancelLongPress = function () {
      if (gs.longTimer != null) {
        try { clearTimeout(gs.longTimer); } catch (err) {}
        gs.longTimer = null;
      }
    };
    var touchDist = function (a, b) {
      var dx = (a.clientX || 0) - (b.clientX || 0);
      var dy = (a.clientY || 0) - (b.clientY || 0);
      return Math.sqrt(dx * dx + dy * dy);
    };
    var pinchTo = function (dist) {
      var st = chartState;
      if (!st || !st.candles.length || !(dist > 0) || !(gs.pinchDist0 > 0)) return;
      var len = st.candles.length;
      var scale = dist / gs.pinchDist0;
      var targetN = Math.round(gs.pinchN / scale);
      targetN = Math.max(chartMinBars(), Math.min(len, targetN));
      var newStart = Math.round(gs.anchor - gs.ratio * targetN);
      if (newStart < 0) newStart = 0;
      if (newStart + targetN > len) newStart = len - targetN;
      if (newStart !== st.start || newStart + targetN !== st.end) {
        applyChartView(newStart, newStart + targetN);
      }
    };

    // 마우스(데스크톱): 기존 포인터 십자선 + 휠 줌. 터치는 touch 이벤트(핀치·팬·길게누르기·더블탭)에서 처리한다.
    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      fromEvent(e);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      if (e.pointerType === 'mouse' && e.buttons === 0) return;
      fromEvent(e);
    });
    // v1.7.0: 데스크톱/테스트용 휠 줌 (마우스 위치 기준 초점 보정)
    canvas.addEventListener('wheel', function (e) {
      var st = chartState;
      if (!st || !st.candles.length) return;
      if (e.preventDefault) e.preventDefault();
      var dy = Number(e.deltaY) || 0;
      if (!dy) return;
      var focus = e.clientX != null ? focusFromClientX(e.clientX) : null;
      chartZoomAt(dy > 0 ? 1.15 : 0.87, focus);
    }, { passive: false });

    // v1.7.0: 두 손가락 핀치 줌인/줌아웃 — 브라우저 화면 확대 대신 차트 봉 개수(표시 범위)를 확대·축소
    canvas.addEventListener('touchstart', function (e) {
      var st = chartState;
      if (!st || !st.candles || !st.candles.length) return;
      var ts = e.touches || [];
      if (ts.length >= 2) {
        if (e.preventDefault) e.preventDefault();
        cancelLongPress();
        gs.mode = 'pinch';
        gs.moved = false; gs.longPressed = false;
        gs.pinchDist0 = touchDist(ts[0], ts[1]) || 1;
        gs.pinchN = st.end - st.start;
        var midX = ((ts[0].clientX || 0) + (ts[1].clientX || 0)) / 2;
        var anchor = focusFromClientX(midX);
        if (anchor == null) anchor = (st.start + st.end) / 2;
        gs.anchor = Math.max(st.start, Math.min(st.end, anchor));
        gs.ratio = (gs.anchor - st.start) / Math.max(1, st.end - st.start);
        gs.lastTapTime = 0;
        return;
      }
      var t = ts[0];
      if (!t) return;
      var now = Date.now();
      // 더블탭 → 기본 줌으로 리셋
      if (gs.lastTapTime && now - gs.lastTapTime <= CHART_DOUBLE_TAP_MS &&
          Math.abs((t.clientX || 0) - gs.lastTapX) <= CHART_TAP_SLOP_PX &&
          Math.abs((t.clientY || 0) - gs.lastTapY) <= CHART_TAP_SLOP_PX) {
        if (e.preventDefault) e.preventDefault();
        cancelLongPress();
        gs.mode = 'dbltap';
        gs.lastTapTime = 0;
        gs.moved = false; gs.longPressed = false;
        chartDefaultView();
        return;
      }
      gs.startX = t.clientX || 0; gs.startY = t.clientY || 0;
      gs.moved = false; gs.longPressed = false;
      gs.mode = 'pending';
      gs.panStart = st.start; gs.panN = st.end - st.start;
      gs.step = (st.geo && st.geo.step) || 1;
      cancelLongPress();
      var sx = t.clientX || 0;
      gs.longTimer = setTimeout(function () {
        gs.longTimer = null;
        if (gs.mode !== 'pending' || gs.moved) return;
        gs.longPressed = true;
        gs.mode = 'cross';
        gs.lastTapTime = 0;
        fromEvent({ clientX: sx });
      }, CHART_LONG_PRESS_MS);
    }, { passive: false });

    canvas.addEventListener('touchmove', function (e) {
      var st = chartState;
      if (!st || !st.candles || !st.candles.length) return;
      var ts = e.touches || [];
      if (gs.mode === 'pinch' && ts.length >= 2) {
        if (e.preventDefault) e.preventDefault();
        pinchTo(touchDist(ts[0], ts[1]));
        return;
      }
      var t = ts[0];
      if (!t) return;
      var dx = (t.clientX || 0) - gs.startX;
      var dy = (t.clientY || 0) - gs.startY;
      if (gs.mode === 'pending') {
        if (Math.abs(dx) > CHART_PAN_START_PX || Math.abs(dy) > CHART_PAN_START_PX) {
          gs.moved = true;
          if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > CHART_PAN_START_PX && !gs.longPressed) {
            gs.mode = 'pan';
            cancelLongPress();
          } else {
            gs.mode = 'scroll';   // 세로 스크롤 → 페이지 스크롤에 맡긴다
            cancelLongPress();
            return;
          }
        }
      }
      if (gs.mode === 'pan') {
        if (e.preventDefault) e.preventDefault();
        var st2 = chartState;
        if (!st2 || !st2.candles.length) return;
        var len2 = st2.candles.length, n2 = gs.panN;
        if (n2 >= len2) return;   // 전체가 다 보이면 이동할 곳이 없다
        var step = Math.max(0.5, gs.step || ((st2.geo && st2.geo.step) || 1));
        // 오른쪽으로 끌면(dx>0) 과거 봉이 보이게 시작 인덱스 감소
        var newStart = gs.panStart - Math.round(dx / step);
        if (newStart < 0) newStart = 0;
        if (newStart > len2 - n2) newStart = len2 - n2;
        if (newStart !== st2.start) applyChartView(newStart, newStart + n2);
        return;
      }
      if (gs.mode === 'cross') {
        if (e.preventDefault) e.preventDefault();
        fromEvent({ clientX: t.clientX });
      }
    }, { passive: false });

    canvas.addEventListener('touchend', function (e) {
      var ts = e.touches || [];
      if (gs.mode === 'pinch') {
        if (ts.length >= 2) return;
        gs.mode = ts.length === 1 ? 'done' : null;
        return;
      }
      if (ts.length > 0) return;
      var mode = gs.mode;
      cancelLongPress();
      if (mode === 'pending' && !gs.moved && !gs.longPressed) {
        // 짧은 탭 → 십자선 (기존 동작 유지)
        var t = (e.changedTouches && e.changedTouches[0]) || null;
        var tx = t ? (t.clientX || 0) : gs.startX;
        var ty = t ? (t.clientY || 0) : gs.startY;
        fromEvent({ clientX: tx });
        gs.lastTapTime = Date.now();
        gs.lastTapX = tx; gs.lastTapY = ty;
      }
      gs.mode = null;
    }, { passive: false });

    canvas.addEventListener('touchcancel', function () {
      cancelLongPress();
      gs.mode = null;
      gs.moved = false;
      gs.longPressed = false;
    }, { passive: false });
  }

  /* ---------- 📰 v2.0.0: 종목별 최신 관련 뉴스 피드 (#secNews · 최대 5건) ----------
   *  - 네이버 증권 뉴스 API: https://m.stock.naver.com/api/news/stock/{code}?page=1&pageSize=5
   *    (실측 응답: 배열 블록 [{ total, items: [{ officeId, articleId, officeName, datetime, title, titleFull, mobileNewsUrl, ... }] }])
   *  - 국내(005930) · 미국(AAPL.O · NVDA.O) 같은 엔드포인트에서 동일 필드로 응답 → parseNewsBlocks 재사용
   *  - 행 탭 → openNewsUrl(NativeBridge.openUrl / 새 창)로 원문 링크 열기 · 빈 배열이면 "최근 관련 뉴스가 없어요" */
  var DETAIL_NEWS_MAX = 5;

  function fmtDetailNewsDate(dt) {
    var s = String(dt == null ? '' : dt).replace(/[^0-9]/g, '');
    if (s.length >= 12) return s.slice(0, 4) + '.' + s.slice(4, 6) + '.' + s.slice(6, 8) + ' ' + s.slice(8, 10) + ':' + s.slice(10, 12);
    if (s.length >= 8) return s.slice(0, 4) + '.' + s.slice(4, 6) + '.' + s.slice(6, 8);
    return '';
  }

  function parseDetailNews(text, code, name) {
    var list = parseNewsBlocks(text, code, name) || [];
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (!n || !n.key || seen[n.key]) continue;
      seen[n.key] = true;
      out.push(n);
    }
    out.sort(function (a, b) {
      if (a.datetime !== b.datetime) return a.datetime < b.datetime ? 1 : -1;
      return 0;
    });
    return out.slice(0, DETAIL_NEWS_MAX);
  }

  function renderDetailNews() {
    var body = document.getElementById('detailNewsBody');
    var sub = document.getElementById('detailNewsSub');
    if (!body) return;
    var code = detailNews.code || currentCode || '';
    if (sub) sub.textContent = detailNews.items.length ? ('최근 ' + detailNews.items.length + '건') : (detailNews.status === 'ready' || detailNews.status === 'empty' ? '' : '불러오는 중…');
    if (detailNews.status === 'loading') {
      body.innerHTML = '<div class="muted pad">관련 뉴스를 불러오는 중…</div>';
      return;
    }
    if (detailNews.status === 'error') {
      body.innerHTML = '<div class="dnews-empty" id="detailNewsError">관련 뉴스를 불러오지 못했어요.</div>';
      return;
    }
    if (!detailNews.items.length) {
      body.innerHTML = '<div class="dnews-empty" id="detailNewsEmpty">최근 관련 뉴스가 없어요</div>';
      return;
    }
    var rows = detailNews.items.map(function (n) {
      return '<button type="button" class="dnews-row" data-detail-news-url="' + esc(n.url) + '" data-news-key="' + esc(n.key) + '">' +
        '<div class="dnews-title">' + esc(n.title) + '</div>' +
        '<div class="dnews-meta">' +
          '<span class="dnews-press">' + esc(n.officeName || '뉴스') + '</span>' +
          '<span class="dnews-time">' + esc(fmtDetailNewsDate(n.datetime)) + '</span>' +
        '</div>' +
      '</button>';
    }).join('');
    body.innerHTML = '<div class="dnews-list" id="detailNewsList" data-news-code="' + esc(code) + '">' + rows + '</div>';
  }

  function loadDetailNews(code) {
    code = code || currentCode;
    if (!code) return Promise.resolve([]);
    var seq = ++detailNewsSeq;
    var nm = detailName();
    detailNews = { code: code, name: nm, status: 'loading', items: [], error: '' };
    var sec = document.getElementById('secNews');
    if (sec) sec.classList.remove('hidden');
    renderDetailNews();
    var url = 'https://m.stock.naver.com/api/news/stock/' + encodeURIComponent(code) + '?page=1&pageSize=' + DETAIL_NEWS_MAX;
    return nativeFetch(url).then(function (text) {
      if (seq !== detailNewsSeq || currentCode !== code) return detailNews.items;
      var items = parseDetailNews(text, code, nm);
      detailNews = { code: code, name: nm, status: items.length ? 'ready' : 'empty', items: items, error: '' };
      renderDetailNews();
      return items;
    }, function (err) {
      if (seq !== detailNewsSeq || currentCode !== code) return detailNews.items;
      detailNews = { code: code, name: nm, status: 'error', items: [], error: (err && err.message) ? err.message : '' };
      renderDetailNews();
      return [];
    });
  }

  function onDetailNewsClick(e) {
    var row = e && e.target && e.target.closest ? e.target.closest('[data-detail-news-url]') : null;
    if (!row) return false;
    openNewsUrl(row.getAttribute('data-detail-news-url'));
    return true;
  }

  /* ============================================================
   * 🤖 v2.0.0: AI 매매 가이드라인 (#btnAiTradeGuide → #aiTradeGuideModal)
   *  - Gemini API 키가 등록되어 있을 때만 사용할 수 있다 (키 없으면 차단 안내 + `🔑 API 키 설정하러 가기`).
   *  - Gemini 에 최근 60일 일봉 캔들 + 이동평균(5/20/60일) + RSI(14) + MACD + 거래량 추세 + 최근 고점/저점 +
   *    현재가/등락률 JSON 을 보내 구조화된 가이드(추세 요약 · 3개 가격 구간 · 체크 포인트 3가지)를 받아 렌더링한다.
   *  - 키는 있지만 API 호출·파싱에 실패하면 차트 지표로 계산한 기본 지지/저항 가이드로 폴백한다.
   *  - 원터치: 매수 예약 / 매도 예약 / 알림 설정 · 자동 세팅(#btnAiAutoSetup → 예약 주문·목표가 알림 일괄 등록)
   * ============================================================ */
  var AI_GUIDE_KEY_MSG = 'Gemini API 키를 등록해야 AI 매매 가이드라인을 사용할 수 있어요.';
  var AI_GUIDE_SYSTEM = [
    "당신은 주식 차트·모의투자 앱 '개미굴'의 AI 매매 가이드라인 분석가입니다.",
    '첨부된 JSON(최근 60일 일봉 캔들 · 이동평균 5/20/60일 · RSI(14) · MACD · 거래량 추세 · 최근 고점/저점 · 현재가/등락률)만 근거로 한국어 매매 가이드라인을 만드세요.',
    '반드시 아래 키를 가진 JSON 객체 하나만 출력하고, 코드블록·설명 문장을 붙이지 마세요.',
    '{"trend":"단기 상승 추세"|"박스권"|"조정 구간","summary":"RSI 61.4 (과열 전) · 20일선 상방 돌파","comment":"한두 줄 전략 코멘트","buyLow":174000,"buyHigh":178500,"buyPrice":178500,"buyNote":"20일 이평선(176,200원) 및 직전 돌파 지지대","sellLow":195000,"sellHigh":202000,"sellPrice":195000,"sellNote":"직전 전고점 매물대 · 도달 시 50% 분할 매도 권장","stopPrice":168000,"stopNote":"60일 이평선 하향 이탈 시 비중 축소 또는 정리","checkpoints":["...","...","..."]}',
    'buyLow <= buyHigh 는 현재가 부근의 1차·2차 분할 매수 구간, sellLow <= sellHigh 는 현재가 위 목표 익절 구간, stopPrice 는 현재가 아래 손절 기준선으로 제시하세요.',
    'checkpoints 는 실천 가능한 핵심 체크 포인트 정확히 3개. 투자 판단과 책임은 본인에게 있다는 점을 전제로 참고용 시나리오만 제시하세요.'
  ].join('\n');
  var aiGuideOpen = false;
  var aiGuideLoading = false;
  var aiGuideMode = '';          // 'locked' | 'loading' | 'gemini' | 'local' | 'error' | ''
  var aiGuideData = null;        // 정규화된 가이드 { trend, trendTone, summary, comment, buy, sell, stop, checkpoints, source }
  var aiGuideSeq = 0;
  var aiGuideLastError = '';
  var aiGuideAutoOpen = false;
  var aiGuideAutoPlan = null;

  function isAiGuideOpen() {
    var el = document.getElementById('aiTradeGuideModal');
    return !!(aiGuideOpen && el && !el.classList.contains('hidden'));
  }

  function aiGuideContext() {
    var code = currentCode;
    if (!code) return null;
    var q = quotes[code] || {};
    var us = isUS();
    return {
      code: code, nm: detailName() || q.name || code, market: currentMarket,
      us: us, price: (q.price != null && isFinite(q.price)) ? q.price : null,
      ratio: (q.ratio != null && isFinite(q.ratio)) ? q.ratio : null,
      currency: us ? 'USD' : 'KRW'
    };
  }

  function aiGuideRoundPrice(v, us) {
    var n = num(v);
    if (n == null || !isFinite(n) || n <= 0) return null;
    return us ? Math.round(n * 100) / 100 : Math.round(n);
  }

  function aiGuideLatestCandles(code) {
    var e = dailyCache[code];
    if (!e || !e.candles || !e.candles.length) return [];
    return e.candles.slice(-60);
  }

  function buildAiGuideChartJson(code) {
    code = code || currentCode;
    if (!code) return null;
    var e = dailyCache[code];
    var ctx = aiGuideContext();
    if (!e || !e.candles || !e.candles.length || !ctx) return null;
    var candles = aiGuideLatestCandles(code);
    var a = (e.analysis && e.analysis.ok) ? e.analysis : null;
    var ind = a ? a.indicators : {};
    var lv = getLevelsFor(code);
    var high60 = null, low60 = null;
    for (var i = 0; i < candles.length; i++) {
      if (high60 == null || candles[i].h > high60) high60 = candles[i].h;
      if (low60 == null || candles[i].l < low60) low60 = candles[i].l;
    }
    return {
      code: code, name: ctx.nm, market: ctx.market, currency: ctx.currency,
      currentPrice: ctx.price, changePct: ctx.ratio,
      indicators: {
        ma5: ind.ma5 != null ? ind.ma5 : null, ma20: ind.ma20 != null ? ind.ma20 : null, ma60: ind.ma60 != null ? ind.ma60 : null,
        rsi14: ind.rsi != null ? ind.rsi : null, macd: ind.macd != null ? ind.macd : null,
        macdSignal: ind.macdSignal != null ? ind.macdSignal : null, macdHist: ind.macdHist != null ? ind.macdHist : null,
        volume: ind.volume != null ? ind.volume : null, avgVol5: ind.avgVol5 != null ? ind.avgVol5 : null,
        volRatio: ind.volRatio != null ? ind.volRatio : null, maLayout: ind.maLayout || null
      },
      levels: lv ? {
        support1: lv.supports[0].price, support2: lv.supports[1].price,
        resistance1: lv.resistances[0].price, resistance2: lv.resistances[1].price,
        stop: lv.sell.stop.price, atr: lv.atr
      } : null,
      recentHigh60: high60, recentLow60: low60,
      candles: candles.map(function (c) {
        return { date: c.t, open: c.o, high: c.h, low: c.l, close: c.c, volume: c.v || 0 };
      })
    };
  }

  function aiGuidePayloadForGemini(chartJson) {
    return {
      systemInstruction: { parts: [{ text: AI_GUIDE_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(chartJson) }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1200, responseMimeType: 'application/json' }
    };
  }

  function parseAiGuideJson(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return null;
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    s = s.slice(a, b + 1);
    try {
      var o = JSON.parse(s);
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : null;
    } catch (e) { return null; }
  }

  function aiGuideTrendTone(trend) {
    var t = String(trend || '');
    if (/상승|강세|매수|돌파|반등/.test(t)) return 'up';
    if (/조정|하락|약세|매도|이탈/.test(t)) return 'down';
    return 'flat';
  }

  function normalizeAiGuide(raw, chartJson) {
    if (!raw || typeof raw !== 'object') return null;
    var us = (chartJson && chartJson.currency === 'USD') || isUS();
    var lv = chartJson && chartJson.levels ? chartJson.levels : null;
    var ind = (chartJson && chartJson.indicators) ? chartJson.indicators : {};
    var price = (chartJson && chartJson.currentPrice != null) ? chartJson.currentPrice : null;
    var rawBuyLow = aiGuideRoundPrice(raw.buyLow != null ? raw.buyLow : (raw.buy && raw.buy.low), us);
    var rawBuyHigh = aiGuideRoundPrice(raw.buyHigh != null ? raw.buyHigh : (raw.buy && raw.buy.high), us);
    var rawSellLow = aiGuideRoundPrice(raw.sellLow != null ? raw.sellLow : (raw.sell && raw.sell.low), us);
    var rawSellHigh = aiGuideRoundPrice(raw.sellHigh != null ? raw.sellHigh : (raw.sell && raw.sell.high), us);
    var stopPrice = aiGuideRoundPrice(raw.stopPrice != null ? raw.stopPrice : (raw.stop && raw.stop.price), us);
    if (rawBuyLow == null && lv) rawBuyLow = aiGuideRoundPrice(lv.support2, us);
    if (rawBuyHigh == null && lv) rawBuyHigh = aiGuideRoundPrice(lv.support1, us);
    if (rawSellLow == null && lv) rawSellLow = aiGuideRoundPrice(lv.resistance1, us);
    if (rawSellHigh == null && lv) rawSellHigh = aiGuideRoundPrice(lv.resistance2, us);
    if (stopPrice == null && lv) stopPrice = aiGuideRoundPrice(lv.stop, us);
    if (rawBuyLow == null || rawBuyHigh == null || rawSellLow == null || rawSellHigh == null || stopPrice == null) return null;
    var buyLow = Math.min(rawBuyLow, rawBuyHigh), buyHigh = Math.max(rawBuyLow, rawBuyHigh);
    var sellLow = Math.min(rawSellLow, rawSellHigh), sellHigh = Math.max(rawSellLow, rawSellHigh);
    var buyPrice = aiGuideRoundPrice(raw.buyPrice, us);
    if (buyPrice == null) buyPrice = buyHigh;   // 1차(현재가에 가까운) 분할 매수 가격
    var sellPrice = aiGuideRoundPrice(raw.sellPrice, us);
    if (sellPrice == null) sellPrice = sellLow; // 1차(현재가에 가까운) 목표 익절 가격
    var cps = [];
    if (Object.prototype.toString.call(raw.checkpoints) === '[object Array]') {
      for (var i = 0; i < raw.checkpoints.length && cps.length < 3; i++) {
        var c = String(raw.checkpoints[i] == null ? '' : raw.checkpoints[i]).trim();
        if (c) cps.push(c);
      }
    }
    var rsi = ind.rsi14 != null ? Number(ind.rsi14).toFixed(1) : null;
    while (cps.length < 3) {
      if (cps.length === 0) cps.push('거래량이 최근 평균 대비 늘어나는지 확인' + (ind.volRatio != null ? ' (현재 ' + Number(ind.volRatio).toFixed(2) + '배)' : ''));
      else if (cps.length === 1) cps.push(fmtMoney(buyHigh) + ' 지지 실패 시 추격 매수 자제 후 ' + fmtMoney(buyLow) + ' 대기');
      else cps.push('RSI ' + (rsi || '—') + ' 기준 70 이상 과열 시 분할 익절, 30 이하 과매도 시 반등 주의');
    }
    var trend = String(raw.trend || raw.trendBadge || '').trim() || '박스권';
    var summary = String(raw.summary || '').trim();
    if (!summary) {
      summary = (rsi ? 'RSI ' + rsi + ' · ' : '') + (ind.ma20 != null && price != null ? (price >= ind.ma20 ? '20일선 상방' : '20일선 하방') : '차트 지표 요약');
    }
    return {
      trend: trend, trendTone: aiGuideTrendTone(trend),
      summary: summary,
      comment: String(raw.comment || raw.strategy || '').trim(),
      buy: { low: buyLow, high: buyHigh, price: buyPrice, note: String(raw.buyNote || '').trim() },
      sell: { low: sellLow, high: sellHigh, price: sellPrice, note: String(raw.sellNote || '').trim() },
      stop: { price: stopPrice, note: String(raw.stopNote || '').trim() },
      checkpoints: cps,
      source: 'gemini'
    };
  }

  function aiGuideRsiLabel(rsi) {
    if (rsi == null || !isFinite(rsi)) return '—';
    if (rsi >= 70) return '과매수';
    if (rsi >= 55) return '과열 전';
    if (rsi >= 45) return '중립';
    if (rsi >= 30) return '약세';
    return '과매도';
  }

  // Gemini 호출 실패 시(키는 등록됨) 차트 지표로 계산하는 기본 지지/저항 가이드
  function computeLocalAiTradeGuide(code) {
    code = code || currentCode;
    var e = code ? dailyCache[code] : null;
    var ctx = aiGuideContext();
    if (!e || !e.analysis || !e.analysis.ok || !ctx) return null;
    var a = e.analysis, ind = a.indicators;
    var lv = getLevelsFor(code);
    if (!lv) return null;
    var us = ctx.us;
    var price = ctx.price != null ? ctx.price : a.lastClose;
    var trend, tone;
    if (a.score >= 2) { trend = '단기 상승 추세'; tone = 'up'; }
    else if (a.score <= -2) { trend = '조정 구간'; tone = 'down'; }
    else { trend = '박스권'; tone = 'flat'; }
    var maDesc = ind.ma20 != null ? (price >= ind.ma20 ? '20일선 상방' : '20일선 하방') : '이평선 계산 중';
    var rsi = ind.rsi != null ? ind.rsi.toFixed(1) : '—';
    var buy1 = aiGuideRoundPrice(lv.buy.t1.price, us), buy2 = aiGuideRoundPrice(lv.buy.t2.price, us);
    var sell1 = aiGuideRoundPrice(lv.sell.t1.price, us), sell2 = aiGuideRoundPrice(lv.sell.t2.price, us);
    var stopP = aiGuideRoundPrice(lv.sell.stop.price, us);
    var topReason = (a.reasons && a.reasons.length) ? a.reasons[0].text : ('기술적 신호 ' + a.verdict);
    var volRatio = ind.volRatio != null ? Number(ind.volRatio).toFixed(2) + '배' : '평균 수준';
    return {
      trend: trend, trendTone: tone,
      summary: 'RSI ' + rsi + ' (' + aiGuideRsiLabel(ind.rsi) + ') · ' + maDesc,
      comment: '기술적 신호 ' + a.verdict + ' (점수 ' + (a.score > 0 ? '+' : '') + a.score + ') · ' + topReason + '.',
      buy: { low: Math.min(buy1, buy2), high: Math.max(buy1, buy2), price: buy1,
        note: lv.buy.t1.sources.join(' · ') + (lv.buy.t1.isAtr ? ' (ATR 추정)' : '') },
      sell: { low: Math.min(sell1, sell2), high: Math.max(sell1, sell2), price: sell1,
        note: lv.sell.t1.sources.join(' · ') + (lv.sell.t1.isAtr ? ' (ATR 추정)' : '') },
      stop: { price: stopP, note: lv.sell.stop.sources.join(' · ') },
      checkpoints: [
        '거래량이 20일 평균 대비 ' + volRatio + ' — 거래량 증가세가 유지되는지 확인',
        fmtMoney(Math.max(buy1, buy2)) + ' 지지 실패 시 추격 매수 자제 후 ' + fmtMoney(Math.min(buy1, buy2)) + ' 대기',
        'RSI ' + rsi + ' — 70 이상 과열 시 분할 익절, 30 이하 과매도 시 반등 주의'
      ],
      source: 'local'
    };
  }

  function aiGuideStockLineText() {
    var ctx = aiGuideContext();
    if (!ctx) return '';
    var priceTxt = ctx.price != null ? fmtMoney(ctx.price) : '—';
    var chg = ctx.ratio != null ? (' ' + signedPct(ctx.ratio)) : '';
    return ctx.nm + ' (' + ctx.code + ') · 현재가 ' + priceTxt + chg + ' · 최근 60일 지표 분석';
  }

  function aiGuideBodyHtml(g) {
    function cardHtml(kind, label, idBase, priceTxt, note, btnId, action, btnTxt) {
      return '<div class="ai-guide-card ' + kind + '" data-ai-card="' + kind + '">' +
        '<div class="ai-guide-card-main">' +
          '<div class="ai-guide-card-label">' + esc(label) + '</div>' +
          '<div class="ai-guide-card-price" id="aiGuide' + idBase + 'Price">' + esc(priceTxt) + '</div>' +
          '<div class="ai-guide-card-note" id="aiGuide' + idBase + 'Note">' + esc(note) + '</div>' +
        '</div>' +
        '<button type="button" id="' + btnId + '" class="ai-guide-card-btn" data-ai-action="' + action + '">' + esc(btnTxt) + '</button>' +
      '</div>';
    }
    var html = '<div class="ai-guide-summary" id="aiGuideSummaryCard">' +
      '<div class="ai-guide-sum-head">' +
        '<span class="ai-guide-trend ' + esc(g.trendTone) + '" id="aiGuideTrend">' + esc(g.trend) + '</span>' +
        '<span class="ai-guide-sum-line" id="aiGuideSummary">' + esc(g.summary) + '</span>' +
      '</div>' +
      (g.comment ? '<div class="ai-guide-comment" id="aiGuideComment">' + esc(g.comment) + '</div>' : '') +
      '</div>';
    html += cardHtml('buy', '1차 · 2차 분할 매수 구간', 'Buy', fmtMoney(g.buy.low) + ' ~ ' + fmtMoney(g.buy.high),
      g.buy.note || '분할 매수 참고 구간', 'btnAiGuideBuy', 'buy', '매수 예약');
    html += cardHtml('sell', '목표 익절 구간 (저항선)', 'Sell', fmtMoney(g.sell.low) + ' ~ ' + fmtMoney(g.sell.high),
      g.sell.note || '목표 익절 참고 구간', 'btnAiGuideSell', 'sell', '매도 예약');
    html += cardHtml('stop', '손절 · 리스크 관리 기준선', 'Stop', fmtMoney(g.stop.price) + ' 이탈 시',
      g.stop.note || '손절 참고 기준선', 'btnAiGuideAlert', 'alert', '알림 설정');
    html += '<div class="ai-guide-checks" id="aiGuideChecks"><div class="ai-guide-checks-title">핵심 체크 포인트</div>' +
      g.checkpoints.map(function (c, i) {
        return '<div class="ai-guide-check"><span class="ai-guide-check-no">' + (i + 1) + '.</span><span>' + esc(c) + '</span></div>';
      }).join('') + '</div>';
    return html;
  }

  function renderAiTradeGuide() {
    var modal = document.getElementById('aiTradeGuideModal');
    if (!modal) return;
    var stockEl = document.getElementById('aiGuideStock');
    if (stockEl) {
      stockEl.textContent = aiGuideStockLineText();
      /* 🔗 v2.1.9: AI 가이드 상단 종목명 줄을 누르면 해당 종목 상세로 이동 */
      var aiCtx = aiGuideContext();
      if (aiCtx && aiCtx.code) {
        stockEl.setAttribute('data-sl-code', String(aiCtx.code).toUpperCase());
        stockEl.setAttribute('data-sl-name', String(aiCtx.nm || aiCtx.code));
        stockEl.setAttribute('data-sl-market', stockLinkMarketOf(aiCtx.code, aiCtx.market));
        stockEl.setAttribute('role', 'button');
        stockEl.classList.add('stock-link-host');
      } else {
        if (stockEl.removeAttribute) {
          stockEl.removeAttribute('data-sl-code'); stockEl.removeAttribute('data-sl-name');
          stockEl.removeAttribute('data-sl-market'); stockEl.removeAttribute('role');
        }
        stockEl.classList.remove('stock-link-host');
      }
    }
    var noticeEl = document.getElementById('aiGuideNotice');
    var bodyEl = document.getElementById('aiGuideBody');
    var refreshBtn = document.getElementById('btnAiGuideRefresh');
    var autoBtn = document.getElementById('btnAiAutoSetup');
    var autoBox = document.getElementById('aiAutoSetupBox');
    var hasKey = !!getHelperApiKey();
    if (!hasKey) { aiGuideMode = 'locked'; aiGuideData = null; aiGuideLoading = false; }
    var locked = aiGuideMode === 'locked' || !hasKey;
    if (refreshBtn) refreshBtn.disabled = locked || aiGuideLoading;
    if (noticeEl) { noticeEl.classList.add('hidden'); noticeEl.textContent = ''; }
    if (!aiGuideAutoOpen) {
      if (autoBox) { autoBox.classList.add('hidden'); autoBox.innerHTML = ''; }
      aiGuideAutoPlan = null;
    }
    if (autoBtn) autoBtn.classList.toggle('hidden', locked || aiGuideLoading || aiGuideMode === 'error' || !aiGuideData);
    if (!bodyEl) return;
    if (locked) {
      bodyEl.innerHTML =
        '<div class="ai-guide-locked" id="aiGuideLocked">' +
          '<div class="ai-guide-locked-ico" aria-hidden="true">🔒</div>' +
          '<div class="ai-guide-locked-msg" id="aiGuideLockedMsg">' + esc(AI_GUIDE_KEY_MSG) + '</div>' +
          '<div class="ai-guide-locked-sub">왼쪽 메뉴 → AI 도우미에서 Gemini API 키를 등록하면 AI가 최근 60일 차트·지표로 매매 가이드라인을 만들어 드려요.</div>' +
          '<button type="button" id="btnAiGuideKeySet" class="ai-guide-key-btn">🔑 API 키 설정하러 가기</button>' +
        '</div>';
      return;
    }
    if (aiGuideMode === 'error') {
      bodyEl.innerHTML = '<div class="ai-guide-loading" id="aiGuideError">⚠️ 일봉 데이터를 불러오지 못해 가이드를 만들 수 없어요. 잠시 후 `다시 분석`을 눌러 주세요.</div>';
      return;
    }
    if (aiGuideLoading || !aiGuideData) {
      bodyEl.innerHTML = '<div class="ai-guide-loading" id="aiGuideLoading">🤖 AI가 최근 60일 캔들·이동평균·RSI·MACD·거래량을 분석하는 중…</div>';
      return;
    }
    var g = aiGuideData;
    if (g.source === 'local' && noticeEl) {
      noticeEl.classList.remove('hidden');
      noticeEl.textContent = '⚠️ AI 응답을 받지 못해 차트 지표로 계산한 기본 가이드를 표시하고 있어요. 잠시 후 `다시 분석`을 눌러 주세요.' +
        (aiGuideLastError ? ' (' + aiGuideLastError + ')' : '');
    }
    bodyEl.innerHTML = aiGuideBodyHtml(g);
  }

  function aiGuideLocalFallback(code, seq) {
    if (seq !== aiGuideSeq || !aiGuideOpen || currentCode !== code) return null;
    var local = computeLocalAiTradeGuide(code);
    aiGuideLoading = false;
    if (local) {
      aiGuideData = local;
      aiGuideMode = 'local';
    } else {
      aiGuideData = null;
      aiGuideMode = 'error';
    }
    renderAiTradeGuide();
    return aiGuideData;
  }

  function loadAiTradeGuide() {
    if (!currentCode) return Promise.resolve(null);
    var key = getHelperApiKey();
    if (!key) {
      aiGuideMode = 'locked'; aiGuideLoading = false; aiGuideData = null;
      renderAiTradeGuide();
      return Promise.resolve(null);
    }
    var code = currentCode;
    var seq = ++aiGuideSeq;
    aiGuideLoading = true; aiGuideMode = 'loading'; aiGuideData = null; aiGuideLastError = '';
    if (aiGuideAutoOpen) { aiGuideAutoOpen = false; aiGuideAutoPlan = null; }
    renderAiTradeGuide();
    var ready = !!(dailyCache[code] && dailyCache[code].candles && dailyCache[code].candles.length);
    var p = ready ? Promise.resolve() : ensureDaily(code, false).then(null, function () { return null; });
    return p.then(function () {
      if (seq !== aiGuideSeq || !aiGuideOpen || currentCode !== code) return null;
      var chartJson = buildAiGuideChartJson(code);
      if (!chartJson) {
        aiGuideLoading = false; aiGuideMode = 'error'; aiGuideData = null;
        renderAiTradeGuide();
        return null;
      }
      var payload = aiGuidePayloadForGemini(chartJson);
      aiGuideMode = 'gemini';
      return helperGeminiAsk(null, key, payload).then(function (text) {
        if (seq !== aiGuideSeq || !aiGuideOpen || currentCode !== code) return null;
        var parsed = parseAiGuideJson(text);
        var g = normalizeAiGuide(parsed, chartJson);
        if (!g) {
          aiGuideLastError = '응답 형식을 읽지 못했어요';
          return aiGuideLocalFallback(code, seq);
        }
        aiGuideLoading = false;
        aiGuideData = g;
        aiGuideMode = 'gemini';
        aiGuideLastError = '';
        renderAiTradeGuide();
        return g;
      }, function (err) {
        if (seq !== aiGuideSeq || !aiGuideOpen || currentCode !== code) return null;
        aiGuideLastError = helperGeminiErrorSummary(err && err.helperBody) || (err && err.message ? String(err.message) : '');
        return aiGuideLocalFallback(code, seq);
      });
    });
  }

  function openAiTradeGuide() {
    if (!currentCode) return false;
    aiGuideOpen = true;
    aiGuideAutoOpen = false; aiGuideAutoPlan = null; aiGuideLastError = '';
    aiGuideData = null; aiGuideMode = ''; aiGuideLoading = false;
    var modal = document.getElementById('aiTradeGuideModal');
    if (modal) modal.classList.remove('hidden');
    if (!getHelperApiKey()) {
      aiGuideMode = 'locked';
      renderAiTradeGuide();
      return true;
    }
    renderAiTradeGuide();
    loadAiTradeGuide();
    return true;
  }

  function closeAiTradeGuide() {
    aiGuideOpen = false;
    aiGuideSeq++;
    aiGuideAutoOpen = false; aiGuideAutoPlan = null;
    aiGuideLoading = false;
    var box = document.getElementById('aiAutoSetupBox');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    var modal = document.getElementById('aiTradeGuideModal');
    if (modal) modal.classList.add('hidden');
  }

  function runAiTradeGuideAnalysis() {
    if (!aiGuideOpen) return null;
    return loadAiTradeGuide();
  }

  function aiGuideGoApiKey() {
    closeAiTradeGuide();
    openHelper();
    toggleHelperKeyBox(true);
    setHelperKeyMsg('Gemini API 키를 입력하고 저장하면 AI 매매 가이드라인을 사용할 수 있어요.', '');
    var inp = document.getElementById('helperApiKeyInput');
    if (inp && inp.focus) { try { inp.focus(); } catch (e) {} }
    toast('🔑 AI 도우미의 API 키 입력 칸으로 이동했어요.');
    return true;
  }

  function aiGuideApplyReservedPrice(price, side) {
    if (price == null) return false;
    setOrderMode('reserved');
    if (side === 'sell') setSellReserveKind('takeProfit');
    var pEl = document.getElementById('paperPriceInput');
    if (pEl) pEl.value = fmtTradePriceInput(price);
    tradePriceEdited = true;
    tradeEditSource = 'qty';
    syncAmountFromQty();
    updateTradeUI();
    var sec = document.getElementById('secTrade');
    if (sec && sec.scrollIntoView) { try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }
    return true;
  }

  function aiGuideBuyAction() {
    var g = aiGuideData, ctx = aiGuideContext();
    if (!g || !ctx || aiGuideMode === 'locked') return false;
    closeAiTradeGuide();
    aiGuideApplyReservedPrice(g.buy.price, 'buy');
    setTradeMsg('AI 가이드라인 분할 매수 구간 ' + fmtOrderPrice(g.buy.price, ctx.market) + '로 예약 매수 가격을 세팅했어요. 수량을 확인하고 매수를 눌러 주세요.', 'ok');
    toast('AI 가이드라인 추천가로 예약 매수 가격을 세팅했어요.');
    return true;
  }

  function aiGuideSellAction() {
    var g = aiGuideData, ctx = aiGuideContext();
    if (!g || !ctx || aiGuideMode === 'locked') return false;
    closeAiTradeGuide();
    aiGuideApplyReservedPrice(g.sell.price, 'sell');
    setTradeMsg('AI 가이드라인 목표 익절 구간 ' + fmtOrderPrice(g.sell.price, ctx.market) + '로 예약 매도 가격을 세팅했어요. 수량을 확인하고 매도를 눌러 주세요.', 'ok');
    toast('AI 가이드라인 목표가로 예약 매도 가격을 세팅했어요.');
    return true;
  }

  function aiGuideAlertAction() {
    var g = aiGuideData, ctx = aiGuideContext();
    if (!g || !ctx || g.stop.price == null || aiGuideMode === 'locked') return false;
    closeAiTradeGuide();
    var target = g.stop.price;
    var isUpper = ctx.price != null && target >= ctx.price;
    var field = document.getElementById(isUpper ? 'priceAlertUpperInput' : 'priceAlertLowerInput');
    if (field) field.value = isUS() ? fmtNumberFixed(target, 2) : String(Math.round(target));
    var sec = document.getElementById('secPriceAlert');
    if (sec && sec.scrollIntoView) { try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {} }
    var msg = document.getElementById('priceAlertMsg');
    if (msg) {
      msg.textContent = 'AI 가이드라인 손절 기준선 ' + fmtOrderPrice(target, ctx.market) + '을 ' + (isUpper ? '상한' : '하한') + ' 목표가에 세팅했어요. [알림 설정]을 눌러 저장하세요.';
      msg.className = 'trade-msg ok';
    }
    toast('AI 가이드라인 기준선을 목표가 알림에 세팅했어요.');
    return true;
  }

  function onAiGuideBodyClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnAiGuideKeySet')) { aiGuideGoApiKey(); return; }
    var btn = t.closest('[data-ai-action]');
    if (!btn) return;
    var act = btn.getAttribute('data-ai-action');
    if (act === 'buy') aiGuideBuyAction();
    else if (act === 'sell') aiGuideSellAction();
    else if (act === 'alert') aiGuideAlertAction();
  }

  /* ---------- 🤖 가이드라인대로 모의투자 자동 세팅 (#btnAiAutoSetup · #aiAutoSetupBox) ----------
   *  - 현금(예수금) 있으면: 추천 분할 매수 가격으로 예약 매수 (매수 가능 수량의 20% 또는 최소 1주 · 확인 창에서 수량 조절)
   *  - 보유 중이면: 추천 목표 익절 가격으로 예약 매도(보유 수량의 50% 또는 1주) + 손절 기준선으로 예약 손절(보유 수량) + 하한 목표가 알림
   *  - 예수금 0원 & 미보유: '모의투자 지갑에 시드머니를 충전하면 자동 예약 매수를 걸 수 있어요' 안내 + 손절·매수 목표가 알림만 등록 */
  function buildAiAutoSetupPlan() {
    var g = aiGuideData;
    var ctx = aiGuideContext();
    if (!g || !ctx || !getHelperApiKey()) return null;
    if (aiGuideMode === 'locked' || aiGuideMode === 'loading' || aiGuideMode === 'error') return null;
    var us = ctx.us;
    var rate = us ? (fxCache.rate || 0) : 1;
    var code = ctx.code;
    var h = findHolding(code);
    var heldQty = h ? (Number(h.qty) || 0) : 0;
    var cashKrw = Number(paper.cash) || 0;
    var plan = {
      code: code, name: ctx.nm, market: ctx.market, us: us, rate: rate,
      cashKrw: cashKrw, heldQty: heldQty, price: ctx.price,
      buy: null, sellTp: null, sellSl: null, alert: null, alertOnly: false, notice: '', warnings: []
    };
    var availableKrw = Math.max(0, cashKrw - reservedBuyCashKrw());
    var affordable = 0;
    if (g.buy.price > 0) {
      if (us) {
        if (rate > 0) affordable = Math.floor((availableKrw / rate) / g.buy.price);
      } else {
        affordable = Math.floor(availableKrw / g.buy.price);
      }
    }
    if (cashKrw > 0 && affordable >= 1) {
      var defQty = Math.max(1, Math.floor(affordable * 0.2));
      if (defQty > affordable) defQty = affordable;
      plan.buy = { side: 'buy', kind: 'limit', price: g.buy.price, qty: defQty, maxQty: affordable, label: '예약 매수', badge: 'buy',
        desc: fmtOrderPrice(g.buy.price, ctx.market) + ' 이하 · 매수 가능 ' + fmtNum(affordable) + '주 중 20% 기본' };
    } else if (cashKrw > 0 && us && !rate) {
      plan.warnings.push('환율을 불러오지 못해 예약 매수는 건너뛰어요.');
    }
    if (heldQty > 0) {
      var tpQty = Math.max(1, Math.floor(heldQty * 0.5));
      if (tpQty > heldQty) tpQty = heldQty;
      plan.sellTp = { side: 'sell', kind: 'takeProfit', price: g.sell.price, qty: tpQty, maxQty: heldQty, label: '예약 매도 (목표 익절)', badge: 'sell',
        desc: fmtOrderPrice(g.sell.price, ctx.market) + ' 이상 · 보유 ' + fmtNum(heldQty) + '주 중 50% 기본' };
      plan.sellSl = { side: 'sell', kind: 'stopLoss', price: g.stop.price, qty: heldQty, maxQty: heldQty, label: '예약 손절', badge: 'stop',
        desc: fmtOrderPrice(g.stop.price, ctx.market) + ' 이하 · 보유 ' + fmtNum(heldQty) + '주' };
      plan.alert = { upper: null, lower: g.stop.price,
        note: '하한 목표가 ' + fmtOrderPrice(g.stop.price, ctx.market) + ' (손절 기준선)' };
    } else {
      plan.alert = {
        upper: g.sell.price,
        lower: g.buy.price,
        note: '상한 목표가 ' + fmtOrderPrice(g.sell.price, ctx.market) + ' · 하한 목표가 ' + fmtOrderPrice(g.buy.price, ctx.market)
      };
    }
    if (!plan.buy && heldQty <= 0) {
      plan.alertOnly = true;
      plan.notice = '모의투자 지갑에 시드머니를 충전하면 자동 예약 매수를 걸 수 있어요. 지금은 손절·매수 목표가 알림만 등록해 드릴게요.';
    }
    return plan;
  }

  function aiAutoRowHtml(row, inputId) {
    var qtyCtl = row.maxQty > 0 ? (
      '<div class="ai-auto-qty-wrap">' +
        '<label class="ai-auto-qty-label" for="' + inputId + '">수량</label>' +
        '<input id="' + inputId + '" class="ai-auto-qty" type="number" inputmode="numeric" min="0" max="' + row.maxQty + '" step="1" value="' + row.qty + '" aria-label="' + esc(row.label) + ' 수량">' +
        '<span class="ai-auto-qty-label">주</span>' +
      '</div>'
    ) : '';
    return '<div class="ai-auto-row" data-ai-auto-row="' + row.side + '-' + row.kind + '">' +
      '<div class="ai-auto-info">' +
        '<div class="ai-auto-name ' + row.badge + '">' + esc(row.label) + '</div>' +
        '<div class="ai-auto-desc">' + esc(row.desc) + '</div>' +
      '</div>' + qtyCtl +
    '</div>';
  }

  function renderAiAutoSetupBox() {
    var box = document.getElementById('aiAutoSetupBox');
    if (!box) return;
    var plan = aiGuideAutoPlan;
    if (!plan || !aiGuideAutoOpen) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var html = '<div class="ai-auto-title" id="aiAutoTitle">🤖 자동 세팅 확인 — 아래 가격·수량으로 바로 등록돼요</div>';
    if (plan.buy) html += aiAutoRowHtml(plan.buy, 'aiAutoBuyQty');
    if (plan.sellTp) html += aiAutoRowHtml(plan.sellTp, 'aiAutoSellTpQty');
    if (plan.sellSl) html += aiAutoRowHtml(plan.sellSl, 'aiAutoSellSlQty');
    if (plan.alert) {
      html += '<div class="ai-auto-row" data-ai-auto-row="alert">' +
        '<div class="ai-auto-info">' +
          '<div class="ai-auto-name stop">목표가 알림</div>' +
          '<div class="ai-auto-desc" id="aiAutoAlertDesc">' + esc(plan.alert.note) + '</div>' +
        '</div>' +
      '</div>';
    }
    var notes = [];
    if (plan.notice) notes.push('<div class="ai-auto-note warn" id="aiAutoNotice">' + esc(plan.notice) + '</div>');
    if (plan.warnings && plan.warnings.length) notes.push('<div class="ai-auto-note warn" id="aiAutoWarn">' + esc(plan.warnings.join(' ')) + '</div>');
    notes.push('<div class="ai-auto-note">등록한 예약 주문은 모의투자 화면 `⏳ 예약 주문 (미체결)` 카드나 종목 상세 주문 카드 아래에서 취소할 수 있고, 목표가 알림은 종목 상세 `🔔 목표가 알림`에서 바꿀 수 있어요.</div>');
    html += notes.join('');
    var confirmText = (plan.buy || plan.sellTp || plan.sellSl) ? '예약 등록하기' : '목표가 알림 등록하기';
    html += '<div class="ai-auto-actions">' +
      '<button type="button" id="btnAiAutoSetupCancel" class="ai-auto-cancel">취소</button>' +
      '<button type="button" id="btnAiAutoSetupConfirm" class="ai-auto-confirm">' + confirmText + '</button>' +
    '</div>';
    box.innerHTML = html;
    box.classList.remove('hidden');
  }

  function openAiAutoSetup() {
    if (!isAiGuideOpen()) return false;
    var plan = buildAiAutoSetupPlan();
    if (!plan) return false;
    if (!plan.buy && !plan.sellTp && !plan.sellSl && !plan.alert) {
      toast('자동 세팅으로 등록할 예약 주문이나 목표가 알림이 없어요.');
      return false;
    }
    aiGuideAutoPlan = plan;
    aiGuideAutoOpen = true;
    renderAiAutoSetupBox();
    var box = document.getElementById('aiAutoSetupBox');
    if (box && box.scrollIntoView) { try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {} }
    return true;
  }

  function closeAiAutoSetup() {
    aiGuideAutoOpen = false;
    aiGuideAutoPlan = null;
    var box = document.getElementById('aiAutoSetupBox');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    return true;
  }

  function confirmAiAutoSetup() {
    var plan = aiGuideAutoPlan;
    if (!plan || !aiGuideAutoOpen) return null;
    var ctx = aiGuideContext();
    if (!ctx || ctx.code !== plan.code) return null;
    function readQty(id, row) {
      if (!row) return 0;
      var el = document.getElementById(id);
      var raw = el ? el.value : '';
      if (raw === '' || raw == null) return row.qty;   // 입력칸이 비어 있으면 기본 수량 사용
      var v = parseInt(raw, 10);
      if (!isFinite(v) || v < 0) v = 0;
      if (v > row.maxQty) v = row.maxQty;
      return v;
    }
    var buyQty = readQty('aiAutoBuyQty', plan.buy);
    var tpQty = readQty('aiAutoSellTpQty', plan.sellTp);
    var slQty = readQty('aiAutoSellSlQty', plan.sellSl);
    if ((plan.buy && buyQty < 1) && (plan.sellTp && tpQty < 1) && (plan.sellSl && slQty < 1) && !plan.alert) {
      toast('등록할 수량을 1주 이상 입력해 주세요.');
      return null;
    }
    var rate = plan.us ? (plan.rate || fxCache.rate || 0) : 1;
    var done = [];
    var orders = [];
    function addOrder(row, qty) {
      if (!row || qty < 1) return;
      if (plan.us && !rate) return;
      var amtLocal = row.price * qty;
      var amtKrw = amtLocal * rate;
      var res2 = registerPendingOrder({
        side: row.side, code: plan.code, nm: plan.name, price: row.price, n: qty,
        us: plan.us, rate: rate, amtLocal: amtLocal, amtKrw: amtKrw,
        reserveKind: row.kind
      });
      if (res2) {
        orders.push(res2);
        done.push(row.label + ' ' + fmtNum(qty) + '주 · ' + fmtOrderPrice(row.price, plan.market));
      }
    }
    addOrder(plan.buy, buyQty);
    addOrder(plan.sellTp, tpQty);
    addOrder(plan.sellSl, slQty);
    var alertDone = false;
    if (plan.alert) {
      var prev = priceAlerts[plan.code] || { upper: null, lower: null, market: currentMarket };
      var upper = plan.alert.upper != null ? plan.alert.upper : prev.upper;
      var lower = plan.alert.lower != null ? plan.alert.lower : prev.lower;
      priceAlerts[plan.code] = { upper: (upper != null && upper > 0) ? upper : null, lower: (lower != null && lower > 0) ? lower : null, market: currentMarket };
      savePriceAlerts();
      clearPriceAlertSentFor(plan.code);
      renderPriceAlertUI(true);
      alertDone = true;
      done.push('목표가 알림');
    }
    aiGuideAutoOpen = false;
    aiGuideAutoPlan = null;
    var box = document.getElementById('aiAutoSetupBox');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    closeAiTradeGuide();
    var summary = '🤖 AI 가이드라인 자동 세팅 완료 — ' + (done.length ? done.join(' · ') : '등록 없음') + ' 등록했어요.';
    toast(summary);
    if (typeof showTopAlertBanner === 'function') showTopAlertBanner('🤖 AI 가이드라인 자동 세팅 · ' + (done.length ? done.join(' · ') : '등록 없음'));
    return { orders: orders, orderCount: orders.length, alert: alertDone, done: done, summary: summary };
  }

  function onAiAutoSetupBoxClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnAiAutoSetupCancel')) { closeAiAutoSetup(); return; }
    if (t.closest('#btnAiAutoSetupConfirm')) { confirmAiAutoSetup(); return; }
  }

  /* ============================================================
   * 🐜 v2.0.0: 내 개미 정보 (개미 등급 5단계 & 업적 배지 도감 30종)
   *  - 왼쪽 ☰ 드로어 `내 개미 정보`(#btnDrawerAntProfile · Lv.N 배지) → #antProfileModal
   *  - 모의투자 기록(paperHistory · holdings · paper.cash · pendingOrders) 기반 자동 계산
   * ============================================================ */
  var ANT_RANKS = [
    { level: 1, name: '일개미', sellMin: 0, profitMin: 0, mode: 'always', condText: '시작 기본 등급' },
    { level: 2, name: '정찰개미', sellMin: 5, profitMin: 100000, mode: 'or', condText: '매도 거래 5회 이상 또는 누적 실현수익 10만 원 이상' },
    { level: 3, name: '병정개미', sellMin: 15, profitMin: 1000000, mode: 'and', condText: '매도 거래 15회 이상 & 누적 실현수익 100만 원 이상' },
    { level: 4, name: '부자개미', sellMin: 30, profitMin: 5000000, mode: 'and', condText: '매도 거래 30회 이상 & 누적 실현수익 500만 원 이상' },
    { level: 5, name: '여왕개미', sellMin: 60, profitMin: 30000000, mode: 'and', condText: '매도 거래 60회 이상 & 누적 실현수익 3,000만 원 이상' }
  ];
  var ANT_BADGES = [
    // 기본 4종
    { id: 'first_buy', emoji: '🌱', name: '첫 발 디딤', desc: '첫 매수 체결', test: function (s) { return s.firstBuy; } },
    { id: 'first_sell', emoji: '📤', name: '첫 매도', desc: '첫 매도 체결', test: function (s) { return s.sellCount >= 1; } },
    { id: 'first_profit', emoji: '🍜', name: '첫 수익의 맛', desc: '첫 익절 성공', test: function (s) { return s.winCount >= 1; } },
    { id: 'cut_loss', emoji: '✂️', name: '손절도 전략', desc: '첫 손절 매도로 리스크 관리', test: function (s) { return s.cutLoss; } },
    // 거래 횟수 5종 (매수 + 매도 합산)
    { id: 'trade_5', emoji: '🔁', name: '거래 5회', desc: '매수·매도 합산 5회 거래', test: function (s) { return s.tradeCount >= 5; } },
    { id: 'trade_15', emoji: '🔁', name: '거래 15회', desc: '매수·매도 합산 15회 거래', test: function (s) { return s.tradeCount >= 15; } },
    { id: 'trade_30', emoji: '🔁', name: '거래 30회', desc: '매수·매도 합산 30회 거래', test: function (s) { return s.tradeCount >= 30; } },
    { id: 'trade_50', emoji: '🔁', name: '거래 50회', desc: '매수·매도 합산 50회 거래', test: function (s) { return s.tradeCount >= 50; } },
    { id: 'trade_100', emoji: '👑', name: '거래 100회', desc: '매수·매도 합산 100회 거래', test: function (s) { return s.tradeCount >= 100; } },
    // 누적 실현수익 6종
    { id: 'profit_100k', emoji: '🍚', name: '국밥 10그릇', desc: '누적 실현수익 10만 원 돌파', test: function (s) { return s.realized >= 100000; } },
    { id: 'profit_1m', emoji: '💰', name: '백만 수익 개미', desc: '누적 실현수익 100만 원 돌파', test: function (s) { return s.realized >= 1000000; } },
    { id: 'profit_5m', emoji: '💵', name: '오백만 수익 개미', desc: '누적 실현수익 500만 원 돌파', test: function (s) { return s.realized >= 5000000; } },
    { id: 'profit_10m', emoji: '💎', name: '천만원 클럽', desc: '누적 실현수익 1,000만 원 돌파', test: function (s) { return s.realized >= 10000000; } },
    { id: 'profit_30m', emoji: '🚗', name: '소나타 오너', desc: '누적 실현수익 3,000만 원 돌파', test: function (s) { return s.realized >= 30000000; } },
    { id: 'profit_100m', emoji: '🏆', name: '1억 수익 개미', desc: '누적 실현수익 1억 원 돌파', test: function (s) { return s.realized >= 100000000; } },
    // 총 자산 2종
    { id: 'asset_10m', emoji: '🏠', name: '부자 개미', desc: '총 자산 1억 원 돌파', test: function (s) { return s.totalAsset >= 100000000; } },
    { id: 'asset_100m', emoji: '🏦', name: '재벌 개미', desc: '총 자산 3억 원 돌파', test: function (s) { return s.totalAsset >= 300000000; } },
    // 연승 4종
    { id: 'streak_2', emoji: '⚡', name: '2연승 개미', desc: '연속 2회 익절 달성', test: function (s) { return s.bestStreak >= 2; } },
    { id: 'streak_3', emoji: '⚡', name: '3연승 개미', desc: '연속 3회 익절 달성', test: function (s) { return s.bestStreak >= 3; } },
    { id: 'win_streak_5', emoji: '🔥', name: '5연승 개미', desc: '연속 5회 익절 달성', test: function (s) { return s.bestStreak >= 5; } },
    { id: 'streak_10', emoji: '🌟', name: '10연승 전설', desc: '연속 10회 익절 달성', test: function (s) { return s.bestStreak >= 10; } },
    // 미국 주식 2종
    { id: 'us_first_buy', emoji: '🌙', name: '야간 개미 입문', desc: '미국 주식 첫 매수 체결', test: function (s) { return s.usBuyCount >= 1; } },
    { id: 'us_first_profit', emoji: '🦅', name: '야간 개미군단', desc: '미국 주식 첫 수익 실현', test: function (s) { return s.usProfit; } },
    // 분산 투자 3종
    { id: 'diversify_3', emoji: '🧩', name: '3종목 분산', desc: '보유 종목 3종목 이상', test: function (s) { return s.holdingsCount >= 3; } },
    { id: 'diversify_5', emoji: '🧺', name: '5종목 분산 투자', desc: '보유 종목 5종목 이상', test: function (s) { return s.holdingsCount >= 5; } },
    { id: 'diversify_10', emoji: '📊', name: '10종목 포트폴리오', desc: '보유 종목 10종목 이상', test: function (s) { return s.holdingsCount >= 10; } },
    // 예약 주문 2종
    { id: 'reserved_first', emoji: '⏳', name: '예약 주문 첫 체결', desc: '예약 주문 자동 체결 성공', test: function (s) { return s.reservedFillCount >= 1; } },
    { id: 'reserved_5', emoji: '⏰', name: '예약 주문 5회 체결', desc: '예약 주문 자동 체결 5회', test: function (s) { return s.reservedFillCount >= 5; } },
    // 수익 캘린더 2종 (실현수익 발생 일수)
    { id: 'profit_days_5', emoji: '📅', name: '수익 5일 달성', desc: '실현수익 발생 5일', test: function (s) { return s.profitDays >= 5; } },
    { id: 'profit_days_10', emoji: '📆', name: '수익 10일 달성', desc: '실현수익 발생 10일', test: function (s) { return s.profitDays >= 10; } },
    // 🏆 v2.0.10: 고난도 업적 4종 (총 34종) — 전설의 개미·무패의 승부사 조건 상향 (1억 수익 개미·10연승 전설과 중복 해소)
    { id: 'legend_ant', emoji: '👑', name: '전설의 개미', desc: '누적 실현수익 2억 원 돌파', test: function (s) { return (s.realized || s.realizedPnl || 0) >= 200000000; } },
    { id: 'diamond_hands', emoji: '💎', name: '다이아 손', desc: '단일 매도 수익률 +100% 달성', test: function (s) { return s.maxSingleSellPct >= 100; } },
    { id: 'win_streak_10', emoji: '🔥', name: '무패의 승부사', desc: '매도 거래 20연속 익절 달성', test: function (s) { return Math.max(s.bestStreak || 0, s.maxWinStreak || 0) >= 20; } },
    { id: 'veteran_100', emoji: '🦅', name: '백전노장', desc: '모의투자 매도 거래 100회 돌파', test: function (s) { return s.sellCount >= 100; } }
  ];
  var antProfileOpen = false;

  function antRankAchieved(rank, stats) {
    if (!rank || rank.mode === 'always') return true;
    if (rank.mode === 'or') return stats.sellCount >= rank.sellMin || stats.realized >= rank.profitMin;
    return stats.sellCount >= rank.sellMin && stats.realized >= rank.profitMin;
  }

  /* 🏆 v2.0.9: 매도 거래 1건의 수익률(%) — 저장된 roiPct 우선, 없으면 손익 ÷ 매수금액 × 100 */
  function paperSellRecordRoiPct(r, pnl) {
    if (!r) return null;
    if (r.roiPct != null && isFinite(Number(r.roiPct))) return Number(r.roiPct);
    var p = (pnl != null) ? pnl : paperRecordRealizedPnl(r);
    var base = (Number(r.avgBuyKrw) || 0) * (Number(r.qty) || 0);
    if (!(base > 0) || p == null || !isFinite(Number(p))) return null;
    return Number(p) / base * 100;
  }

  function computeAntStats() {
    var h = paperHistorySummary();
    var tsum = paperTotalSummary();
    var totalAsset = (Number(paper.cash) || 0) + tsum.val;
    var sellRecords = [];
    var buyRecords = [];
    var usBuyCount = 0;
    var reservedFillCount = 0;
    var maxSingleSellPct = 0;
    for (var i = 0; i < paperHistory.length; i++) {
      var r = paperHistory[i];
      if (!r) continue;
      if (r.reserved) reservedFillCount += 1;
      if (r.side === 'sell') {
        var sp = paperRecordRealizedPnl(r);
        var sroi = paperSellRecordRoiPct(r, sp);
        if (sroi != null && isFinite(sroi) && sroi > maxSingleSellPct) maxSingleSellPct = sroi;
        sellRecords.push({ ts: Number(r.ts) || 0, idx: i, pnl: sp, market: r.market, code: r.code, reserved: !!r.reserved });
      } else if (r.side === 'buy') {
        var bm = String(r.market || '').toLowerCase();
        var isUsRec = (bm === 'us' || bm === 'usa' || r.ccy === 'USD');
        if (isUsRec) usBuyCount += 1;
        buyRecords.push({ ts: Number(r.ts) || 0, idx: i, code: r.code, market: r.market });
      }
    }
    // 미국 주식 보유 중이면(거래내역 없이 보유만) 미국 첫 매수 달성으로 인정
    if (!usBuyCount) {
      for (var hi = 0; hi < paper.holdings.length; hi++) {
        var hd = paper.holdings[hi];
        if (hd && (String(hd.ccy || '').toUpperCase() === 'USD' || String(hd.market || '').toUpperCase() === 'US')) { usBuyCount = 1; break; }
      }
    }
    sellRecords.sort(function (a, b) { return (a.ts - b.ts) || (a.idx - b.idx); });
    var streak = 0, bestStreak = 0, usProfit = false, cutLoss = false, reservedFill = false;
    var dayPnl = {};
    for (var j = 0; j < sellRecords.length; j++) {
      var sr = sellRecords[j];
      if (sr.pnl != null && sr.pnl > 0) {
        streak += 1;
        if (streak > bestStreak) bestStreak = streak;
        if (sr.market === 'us') usProfit = true;
      } else if (sr.pnl != null && sr.pnl < 0) {
        streak = 0;
        cutLoss = true;
      } else {
        streak = 0;
      }
      if (sr.reserved) reservedFill = true;
      if (sr.pnl != null && sr.pnl !== 0 && sr.ts > 0) {
        var d = new Date(sr.ts);
        var dk = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
        dayPnl[dk] = (dayPnl[dk] || 0) + sr.pnl;
      }
    }
    var profitDays = 0;
    for (var k0 in dayPnl) { if (Object.prototype.hasOwnProperty.call(dayPnl, k0) && dayPnl[k0] > 0) profitDays += 1; }
    buyRecords.sort(function (a, b) { return (a.ts - b.ts) || (a.idx - b.idx); });
    var seen = {}, repeatBuys = 0;
    for (var b = 0; b < buyRecords.length; b++) {
      var c = String(buyRecords[b].code || '').toUpperCase();
      if (seen[c]) repeatBuys += 1;
      seen[c] = true;
    }
    var firstBuy = buyRecords.length > 0 || paper.holdings.length > 0;
    var decided = h.winCount + h.loseCount;
    var winRate = decided > 0 ? (h.winCount / decided * 100) : 0;
    var tradeCount = h.buyCount + h.sellCount;
    return {
      buyCount: h.buyCount, sellCount: h.sellCount, tradeCount: tradeCount, realized: h.realized, realizedPnl: h.realized,
      maxSingleSellPct: maxSingleSellPct, maxWinStreak: bestStreak,
      winCount: h.winCount, loseCount: h.loseCount, flatCount: h.flatCount,
      winRate: winRate, totalAsset: totalAsset, holdingsCount: paper.holdings.length,
      cash: Number(paper.cash) || 0, pendingCount: pendingOrders.length,
      bestStreak: bestStreak, usProfit: usProfit, cutLoss: cutLoss, reservedFill: reservedFill,
      reservedFillCount: reservedFillCount, usBuyCount: usBuyCount, profitDays: profitDays,
      repeatBuys: repeatBuys, firstBuy: firstBuy
    };
  }

  function computeAntProfile() {
    var s = computeAntStats();
    var current = ANT_RANKS[0];
    for (var i = 0; i < ANT_RANKS.length; i++) {
      if (antRankAchieved(ANT_RANKS[i], s)) current = ANT_RANKS[i];
    }
    var idx = current.level - 1;
    var next = ANT_RANKS[idx + 1] || null;
    var progress = 100, remainText = '최고 등급 달성!';
    if (next) {
      var pSell = next.sellMin > 0 ? Math.min(1, Math.max(0, s.sellCount / next.sellMin)) : 1;
      var pProfit = next.profitMin > 0 ? Math.min(1, Math.max(0, s.realized / next.profitMin)) : 1;
      progress = next.mode === 'or' ? Math.max(pSell, pProfit) : Math.min(pSell, pProfit);
      progress = Math.round(progress * 1000) / 10;
      if (progress >= 100) progress = 100;
      var parts = [];
      var sellLeft = Math.max(0, next.sellMin - s.sellCount);
      var profitLeft = Math.max(0, next.profitMin - s.realized);
      if (next.mode === 'or') {
        if (pSell >= pProfit) { if (sellLeft > 0) parts.push('매도 ' + fmtNum(sellLeft) + '회'); }
        else { if (profitLeft > 0) parts.push(fmtNum(Math.ceil(profitLeft)) + '원'); }
      } else {
        if (sellLeft > 0) parts.push('매도 ' + fmtNum(sellLeft) + '회');
        if (profitLeft > 0) parts.push(fmtNum(Math.ceil(profitLeft)) + '원');
      }
      remainText = parts.length ? (parts.join(' · ') + ' 남음 (' + progress + '%)') : ('조건 충족 (' + progress + '%)');
    }
    var badges = ANT_BADGES.map(function (b) {
      var ok = false;
      try { ok = !!b.test(s); } catch (e) { ok = false; }
      return { id: b.id, emoji: b.emoji, name: b.name, desc: b.desc, achieved: ok };
    });
    var achievedCount = 0;
    for (var bi = 0; bi < badges.length; bi++) if (badges[bi].achieved) achievedCount++;
    return {
      stats: s, rank: current, next: next, progress: progress, remainText: remainText,
      condText: next ? next.condText : '최고 등급 여왕개미 달성',
      badges: badges, achievedCount: achievedCount, totalBadges: badges.length,
      rankText: 'Lv.' + current.level + ' ' + current.name, levelText: 'Lv.' + current.level
    };
  }

  function renderAntProfileUI() {
    var p = computeAntProfile();
    /* 👑 v2.0.6: 관리자 대시보드 전용 버튼(드로어 맨 아래 도우미 오른쪽) — admin3240 로그인일 때만 표시 */
    var drawerAdminBtn = document.getElementById('btnDrawerAdmin');
    if (drawerAdminBtn) drawerAdminBtn.hidden = !authIsAdminSession();
    var lvBadge = document.getElementById('drawerAntLevelBadge');
    var nickSub = getAntNickname();
    /* 🐜 v2.0.7(steering): 내 개미 정보 배지 — 닉네임이 있으면 `닉네임 · Lv.N`(예: Admin · Lv.1), 없으면 `Lv.N` 만 표시 */
    if (lvBadge) lvBadge.textContent = nickSub ? (nickSub + ' · ' + p.levelText) : p.levelText;
    var sub = document.getElementById('drawerAntProfileSummary');
    /* 요약 줄은 닉네임을 빼고 `일개미 · 업적 N/30 달성` 으로 깔끔하게 유지 (닉네임은 등급 배지에 표시) */
    if (sub) sub.textContent = p.rank.name + ' · 업적 ' + p.achievedCount + '/' + p.totalBadges + ' 달성';
    /* 💬 v2.0.7(steering): 자유게시판 제목 옆 닉네임 배지는 제거됨 */
    var body = document.getElementById('antProfileBody');
    if (!body) return p;
    var steps = ANT_RANKS.map(function (r) {
      var cls = r.level === p.rank.level ? 'active' : (r.level < p.rank.level ? 'done' : 'locked');
      return '<span class="ant-rank-step ' + cls + '" data-ant-rank="' + r.level + '">Lv.' + r.level + ' ' + r.name + '</span>';
    }).join('');
    var curTitle = getAntTitle();
    var cards = p.badges.map(function (b) {
      /* 🎖️ v2.0.9: 달성한 배지를 탭하면 대표 칭호로 장착/해제 토글 */
      var titleText = antBadgeTitleText(b);
      var equipped = !!(b.achieved && curTitle && curTitle === titleText);
      var cls = 'ant-badge-card ' + (b.achieved ? 'achieved' : 'locked') + (equipped ? ' title-on' : '');
      var extraAttrs = b.achieved ? (' role="button" tabindex="0" data-ant-title="' + b.id + '"') : '';
      var statusText = equipped ? '🎖️ 대표 칭호' : (b.achieved ? '달성 완료' : '미달성');
      return '<div class="' + cls + '" data-badge-id="' + b.id + '" data-achieved="' + (b.achieved ? 'true' : 'false') + '"' + extraAttrs + '>' +
        '<span class="ant-badge-status">' + statusText + '</span>' +
        '<div class="ant-badge-name">' + b.emoji + ' ' + esc(b.name) + '</div>' +
        '<div class="ant-badge-desc">' + esc(b.desc) + '</div>' +
      '</div>';
    }).join('');
    body.innerHTML =
      antAdminHeaderHtml() +
      boardAntNickCardHtml() +
      '<div class="ant-rank-card" id="antRankCard">' +
        '<div class="ant-rank-top">' +
          '<div>' +
            '<div class="ant-rank-label">현재 내 등급</div>' +
            '<div class="ant-rank-current" id="antRankCurrent">' + esc(p.rankText) + '</div>' +
          '</div>' +
          '<div class="ant-rank-next" id="antRankNext">' + (p.next ? ('다음 등급: ' + esc('Lv.' + p.next.level + ' ' + p.next.name)) : '최고 등급 달성!') + '</div>' +
        '</div>' +
        '<div class="ant-rank-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.progress + '">' +
          '<div id="antRankProgressBar" class="ant-rank-bar-fill" style="width:' + p.progress + '%"></div>' +
        '</div>' +
        '<div class="ant-rank-cond-row">' +
          '<span class="ant-rank-cond" id="antRankCondition">' + (p.next ? '달성 조건: ' + esc(p.condText) : esc(p.condText)) + '</span>' +
          '<span class="ant-rank-pct" id="antRankProgressPct">' + p.progress + '%</span>' +
        '</div>' +
        '<div class="ant-rank-remain" id="antRankRemain">' + esc(p.remainText) + '</div>' +
        '<div class="ant-rank-steps" id="antRankSteps">' + steps + '</div>' +
      '</div>' +
      '<div class="ant-badge-head">' +
        '<span class="ant-badge-title">업적 배지 도감</span>' +
        '<span class="ant-badge-count" id="antBadgeCount">' + p.achievedCount + ' / ' + p.totalBadges + ' 달성</span>' +
      '</div>' +
      '<div class="ant-badge-hint" id="antBadgeHint">🎖️ 달성한 배지를 누르면 대표 칭호로 장착·해제돼요.</div>' +
      '<div class="ant-badge-grid" id="antBadgeGrid">' + cards + '</div>' +
      antAccountCardHtml();
    renderAdminDashboardUI();
    return p;
  }

  function isAntProfileOpen() {
    var modal = document.getElementById('antProfileModal');
    return !!(antProfileOpen && modal && !modal.classList.contains('hidden'));
  }

  function openAntProfile() {
    closeDrawer();
    antProfileOpen = true;
    renderAntProfileUI();
    var modal = document.getElementById('antProfileModal');
    if (modal) modal.classList.remove('hidden');
    return true;
  }

  function closeAntProfile() {
    antProfileOpen = false;
    authState.showAccountInfo = false;
    var modal = document.getElementById('antProfileModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }

  /* 👑 v2.0.6: 관리자 대시보드 전용 모달 (#adminDashboardModal) — 드로어 맨 아래 도우미 오른쪽 `👑 관리자` 버튼
   *  - admin3240(또는 app_data.isAdmin) 로그인일 때만 열림 · 👑 내 개미 정보 모달에는 배지 + ID 만 남긴다. */
  var adminDashOpen = false;
  function isAdminDashboardOpen() {
    var modal = document.getElementById('adminDashboardModal');
    return !!(adminDashOpen && modal && !modal.classList.contains('hidden'));
  }
  function renderAdminDashboardUI() {
    var body = document.getElementById('adminDashboardBody');
    if (!body) return false;
    body.innerHTML = antAdminDashboardHtml();
    return true;
  }
  function openAdminDashboard() {
    if (!authIsAdminSession()) {
      try { toast('관리자 계정으로 로그인했을 때만 열 수 있어요.'); } catch (e) {}
      return false;
    }
    closeDrawer();
    adminDashOpen = true;
    renderAdminDashboardUI();
    var modal = document.getElementById('adminDashboardModal');
    if (modal) modal.classList.remove('hidden');
    authFetchUsers();
    return true;
  }
  function closeAdminDashboard() {
    adminDashOpen = false;
    authState.tempPassword = null;   // 🔐 임시 비밀번호는 대시보드를 닫으면 다시 보이지 않는다
    var modal = document.getElementById('adminDashboardModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }
  function onAdminDashClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnAdminDashClose')) { closeAdminDashboard(); return; }
    /* 🎟️ v2.0.6: 회원가입 초대 코드 설정 */
    if (t.closest('#btnAdminInviteRandom')) {
      var gen = authGenerateInviteCode();
      var invInp = document.getElementById('adminInviteCodeInput');
      if (invInp) invInp.value = gen;
      var invMsg = document.getElementById('adminInviteMsg');
      if (invMsg) invMsg.textContent = '🎲 새 초대 코드를 만들었어요: ' + gen + ' — 저장을 누르면 적용돼요.';
      return;
    }
    if (t.closest('#btnAdminInviteSave')) { authSaveInviteCode(authInputVal('adminInviteCodeInput')); return; }
    if (t.closest('#btnAdminInviteClear')) { authSaveInviteCode(''); return; }
    if (t.closest('#btnAdminRefresh')) { authFetchUsers(); return; }
    var banBtn = t.closest('[data-admin-ban]');
    if (banBtn) { authToggleBan(banBtn.getAttribute('data-admin-ban')); return; }
    var pwBtn = t.closest('[data-admin-resetpw]');
    if (pwBtn) { authResetUserPassword(pwBtn.getAttribute('data-admin-resetpw')); return; }
  }

  /* ============================================================
   * 13. 모달 / 토스트
   * ============================================================ */
  var modalResolve = null;
  var modalRequireText = '';   // 🔒 v2.0.9: 이 값이 있으면 입력칸에 정확히 이 문자열(trim 후)을 입력해야 확인 버튼 활성화
  function confirmDialog(msg, okText, opts) {
    return new Promise(function (resolve) {
      modalResolve = resolve;
      document.getElementById('modalMsg').textContent = msg;
      var okBtn = document.getElementById('modalOk');
      okBtn.textContent = okText || '확인';
      var wrap = document.getElementById('modalInputWrap');
      var inp = document.getElementById('modalInput');
      var hint = document.getElementById('modalInputHint');
      modalRequireText = (opts && opts.requireText) ? String(opts.requireText) : '';
      if (wrap && inp && hint) {
        inp.value = '';
        if (modalRequireText) {
          inp.placeholder = modalRequireText;
          hint.textContent = (opts && opts.hint) ? String(opts.hint) : ("진행하려면 아래에 '" + modalRequireText + "'를 입력해 주세요.");
          wrap.classList.remove('hidden');
          okBtn.disabled = true;
          okBtn.classList.add('locked');
        } else {
          inp.placeholder = '초기화';
          hint.textContent = '';
          wrap.classList.add('hidden');
          okBtn.disabled = false;
          okBtn.classList.remove('locked');
        }
      }
      document.getElementById('modal').classList.remove('hidden');
    });
  }
  function onModalInputChange() {
    var inp = document.getElementById('modalInput');
    var okBtn = document.getElementById('modalOk');
    if (!inp || !okBtn) return;
    if (!modalRequireText) { okBtn.disabled = false; okBtn.classList.remove('locked'); return; }
    var matched = String(inp.value || '').trim() === modalRequireText;
    okBtn.disabled = !matched;
    if (matched) okBtn.classList.remove('locked'); else okBtn.classList.add('locked');
  }
  function onModalOkClick() {
    if (modalRequireText) {
      var inp = document.getElementById('modalInput');
      if (!inp || String(inp.value || '').trim() !== modalRequireText) return;   // 🔒 잠금: 입력 불일치면 무시
    }
    closeModal(true);
  }
  function closeModal(result) {
    document.getElementById('modal').classList.add('hidden');
    modalRequireText = '';
    var wrap = document.getElementById('modalInputWrap');
    var inp = document.getElementById('modalInput');
    var okBtn = document.getElementById('modalOk');
    if (wrap) wrap.classList.add('hidden');
    if (inp) inp.value = '';
    if (okBtn) { okBtn.disabled = false; okBtn.classList.remove('locked'); }
    var r = modalResolve;
    modalResolve = null;
    if (r) r(result);
  }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2300);
  }

  function askDelete(code, gid) {
    var g = gid ? findGroup(gid) : null;
    var nm = '';
    if (g) {
      for (var i = 0; i < g.stocks.length; i++) {
        if (g.stocks[i].code === code) { nm = g.stocks[i].name; break; }
      }
    }
    if (!nm) {
      var s = findStock(code);
      nm = (s && s.stock.name) || (quotes[code] && quotes[code].name) || (currentCode === code ? detailName() : '') || code;
    }
    if (g) {
      confirmDialog('‘' + nm + '’을(를) ‘' + g.name + '’에서 삭제할까요?', '삭제').then(function (ok) {
        if (!ok) return;
        removeStockFromGroup(g.id, code);
        afterWatchlistChange();
        toast('‘' + nm + '’을(를) ‘' + g.name + '’에서 삭제했습니다.');
      });
      return;
    }
    confirmDialog('‘' + nm + '’을(를) 관심 종목에서 삭제할까요?', '삭제').then(function (ok) {
      if (!ok) return;
      removeFromWatchlist(code);
      afterWatchlistChange();
      toast('‘' + nm + '’을(를) 삭제했습니다.');
    });
  }

  function onDetailActionClick(e) {
    if (!currentCode) return;
    var t = e.target;
    var rm = t.closest ? t.closest('[data-drmgid]') : null;
    if (rm) {
      askDelete(currentCode, rm.getAttribute('data-drmgid'));
      return;
    }
    var gbtn = t.closest ? t.closest('.g-choice') : null;
    if (gbtn && gbtn.getAttribute('data-dgid')) {
      var gid = gbtn.getAttribute('data-dgid');
      var nm = detailName();
      var res = addStockToGroup(gid, { code: currentCode, name: nm });
      detailChooserOpen = false;
      if (res.ok) {
        toast('‘' + nm + '’을(를) ‘' + res.group.name + '’에 추가했습니다.');
        refreshAfterAdd(currentCode);
        updateDetailHeader();
      } else {
        toast('이미 ‘' + res.group.name + '’에 있습니다.');
      }
      renderDetailAction();
      return;
    }
    var addBtn = t.closest ? t.closest('#btnWatchAdd') : null;
    if (addBtn) {
      detailChooserOpen = !detailChooserOpen;
      renderDetailAction();
    }
  }

  /* ============================================================
   * 13.5 🔄 v1.7.3: GitHub 원터치 인앱 업데이트
   *   - version.json 을 먼저 보고, 실패하면 GitHub Releases latest API 로 폴백한다.
   *   - remote.versionCode > localVersionCode 이면 #updateModal 을 띄운다.
   *   - [지금 업데이트] → NativeBridge.downloadAndInstallApk(apkUrl) → 진행률 콜백
   *     window.__onApkDownloadProgress(pct, status, msg) → 다운로드 후 설치 화면.
   *   - 왼쪽 ☰ 드로어의 `🔄 앱 업데이트 확인` 버튼(#btnDrawerUpdate)으로 수동 확인.
   * ============================================================ */
  function getLocalVersionInfo() {
    var info = { versionCode: APP_VERSION_CODE, versionName: currentAppVersion() };
    try {
      if (window.NativeBridge && typeof window.NativeBridge.getAppVersionInfo === 'function') {
        var raw = window.NativeBridge.getAppVersionInfo();
        var o = (typeof raw === 'string') ? JSON.parse(raw) : raw;
        if (o) {
          if (o.versionCode != null && isFinite(Number(o.versionCode)) && Number(o.versionCode) > 0) {
            info.versionCode = Number(o.versionCode);
          }
          if (o.versionName) info.versionName = String(o.versionName).replace(/^v/i, '').trim();
        }
      }
    } catch (e) {}
    /* ⚡ v2.1.1: OTA 웹 번들 버전이 APK 매니페스트 버전보다 높으면 번들 버전을 표시·비교에 쓴다 */
    try {
      if (compareVersionNames(APP_VERSION, info.versionName) > 0) info.versionName = APP_VERSION;
    } catch (e) {}
    return info;
  }

  function parseVersionNameParts(name) {
    var s = String(name == null ? '' : name).replace(/^v/i, '').trim();
    var m = s.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (!m) return [0, 0, 0];
    return [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)];
  }

  function compareVersionNames(a, b) {
    var pa = parseVersionNameParts(a);
    var pb = parseVersionNameParts(b);
    for (var i = 0; i < 3; i++) {
      if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
  }

  function isUpdateNewer(remote, local) {
    if (!remote || !remote.versionName) return false;
    var rc = remote.versionCode;
    var lc = local ? local.versionCode : null;
    var rcOk = rc != null && rc !== '' && isFinite(Number(rc)) && Number(rc) > 0;
    var lcOk = lc != null && lc !== '' && isFinite(Number(lc)) && Number(lc) > 0;
    if (rcOk && lcOk) return Number(rc) > Number(lc);
    return compareVersionNames(remote.versionName, (local && local.versionName) || '') > 0;
  }

  function updateNotesLines(remote) {
    var n = remote ? remote.notes : null;
    if (Array.isArray(n)) {
      var out = [];
      for (var i = 0; i < n.length; i++) {
        var s = String(n[i] == null ? '' : n[i]).trim();
        if (s) out.push(s);
      }
      if (out.length) return out;
    } else if (typeof n === 'string' && n.trim()) {
      var parts = n.split(/\r?\n/);
      var lines = [];
      for (var j = 0; j < parts.length; j++) {
        var t = parts[j].trim();
        if (t) lines.push(t);
      }
      if (lines.length) return lines;
    }
    return ['새 버전이 나왔어요. 지금 업데이트하세요!'];
  }

  function parseUpdateVersionJson(text) {
    var o = (typeof text === 'string') ? JSON.parse(text.replace(/^\uFEFF/, '')) : text;
    if (!o || typeof o !== 'object') throw new Error('버전 정보 형식이 올바르지 않아요.');
    var name = String(o.versionName || o.version || '').replace(/^v/i, '').trim();
    if (!name) throw new Error('버전 이름이 없어요.');
    var code = (o.versionCode != null && o.versionCode !== '' && isFinite(Number(o.versionCode))) ? Number(o.versionCode) : null;
    var apkUrl = String(o.apkUrl || '').trim() || UPDATE_FALLBACK_APK_URL;
    if (!/^https:\/\//i.test(apkUrl)) throw new Error('업데이트 주소가 https 가 아니에요.');
    /* ⚡ v2.1.0: OTA 웹 번들 필드 — otaCode · otaVersion · otaMinVersionCode · otaFiles { index.html · style.css · app.js : { url, sha256 } } */
    var otaCode = (o.otaCode != null && o.otaCode !== '' && isFinite(Number(o.otaCode)) && Number(o.otaCode) > 0) ? Number(o.otaCode) : null;
    var otaMin = (o.otaMinVersionCode != null && o.otaMinVersionCode !== '' && isFinite(Number(o.otaMinVersionCode))) ? Number(o.otaMinVersionCode) : null;
    var otaVersion = String(o.otaVersion || '').replace(/^v/i, '').trim() || name;
    /* 🐜 v2.1.4: protectedAccounts — 관리자 대시보드에서 벤·비밀번호 초기화를 막을 계정 목록 */
    var protectedAccounts = [];
    if (Array.isArray(o.protectedAccounts)) {
      for (var pidx = 0; pidx < o.protectedAccounts.length; pidx++) {
        var pname = normalizeProtectedUsername(o.protectedAccounts[pidx]);
        if (pname && protectedAccounts.indexOf(pname) < 0) protectedAccounts.push(pname);
      }
    }
    return {
      versionCode: code,
      versionName: name,
      apkUrl: apkUrl,
      notes: o.notes != null ? o.notes : (o.changelog != null ? o.changelog : ''),
      releaseUrl: o.releaseUrl || '',
      otaCode: otaCode,
      otaVersion: otaVersion,
      otaMinVersionCode: otaMin,
      otaFiles: (o.otaFiles && typeof o.otaFiles === 'object') ? o.otaFiles : null,
      protectedAccounts: protectedAccounts
    };
  }

  function parseLatestReleaseJson(text) {
    var o = (typeof text === 'string') ? JSON.parse(text.replace(/^\uFEFF/, '')) : text;
    if (!o || typeof o !== 'object') throw new Error('릴리즈 정보 형식이 올바르지 않아요.');
    var tag = String(o.tag_name || o.name || '').replace(/^v/i, '').trim();
    if (!tag) throw new Error('릴리즈 버전을 찾지 못했어요.');
    var assets = o.assets || [];
    var apkUrl = '';
    for (var i = 0; i < assets.length; i++) {
      var a = assets[i] || {};
      var url = String(a.browser_download_url || '');
      if (!url) continue;
      if (/stock-chart-app\.apk$/i.test(url) || /\.apk$/i.test(url)) { apkUrl = url; break; }
    }
    if (!apkUrl) apkUrl = UPDATE_FALLBACK_APK_URL;
    return {
      versionCode: null,
      versionName: tag,
      apkUrl: apkUrl,
      notes: o.body || o.name || '',
      releaseUrl: o.html_url || ''
    };
  }

  // v1.8.0: 두 후보(releases/latest API · version.json) 중 더 높은 버전을 고른다.
  function pickNewerUpdate(a, b) {
    if (!a) return b;
    if (!b) return a;
    var ac = Number(a.versionCode), bc = Number(b.versionCode);
    var aHas = a.versionCode != null && a.versionCode !== '' && isFinite(ac) && ac > 0;
    var bHas = b.versionCode != null && b.versionCode !== '' && isFinite(bc) && bc > 0;
    if (aHas && bHas) return ac >= bc ? a : b;
    return compareVersionNames(a.versionName, b.versionName) >= 0 ? a : b;
  }

  /* v1.8.0: 업데이트 후보 조회 — GitHub `releases/latest` API 와 `version.json` 을 함께 조회하고
   * 더 높은 버전(compareVersionNames 기준)을 선택한다. 5분 raw 캐시(Cache-Control: max-age=300)만 보지 않는다.
   * (Cache-Control: no-cache 헤더는 MainActivity.doFetch 가 GitHub 호스트 요청에 붙인다.) */
  function fetchUpdateCandidate() {
    var ts = String(Date.now());
    var latestP = nativeFetch(UPDATE_LATEST_API_URL + '?t=' + ts).then(function (text) {
      return parseLatestReleaseJson(text);
    }).then(null, function () { return null; });
    var versionP = nativeFetch(UPDATE_CHECK_URL + '?t=' + ts).then(function (text) {
      var parsed = parseUpdateVersionJson(text);
      lastVersionJsonCandidate = parsed;   // ⚡ v2.1.0: OTA 필드(otaCode · otaMinVersionCode · otaFiles) 포함 후보 보관
      /* 🐜 v2.1.4: version.json protectedAccounts 를 보호 계정 목록에 합치고 localStorage 에 캐시 */
      if (parsed && Array.isArray(parsed.protectedAccounts) && parsed.protectedAccounts.length) {
        applyRemoteProtectedAccounts(parsed.protectedAccounts);
      }
      return parsed;
    }).then(null, function () { lastVersionJsonCandidate = null; return null; });
    return Promise.all([latestP, versionP]).then(function (res) {
      var best = pickNewerUpdate(res[0], res[1]);
      if (!best) throw new Error('업데이트 정보를 불러오지 못했어요.');
      return best;
    });
  }

  /* ---------- ⚡ v2.1.0: OTA 웹 번들 자동 업데이트 (APK 재설치 생략) ----------
   *  - AndroidOtaBridge.getOtaInfo() → { otaCode, otaVersion, otaForVersionCode, hasOta, appOtaCode }
   *  - AndroidOtaBridge.checkOtaNow() → version.json 확인 · 3개 파일 다운로드 · SHA-256 검증 · web_ota/ 원자적 교체
   *  - 교체 완료 시 네이티브가 window.__onOtaReady(otaVersion) 호출 → 상단 배너 `⚡ 새 버전(vX.Y.Z) 준비 완료! [지금 적용]`
   *  - AndroidOtaBridge.applyOtaNow() → webView.reload() 로 즉시 반영 (다음 실행 시엔 자동 적용)
   *  - 브리지가 없으면(미리보기·브라우저) APP_OTA_CODE 기준으로만 안내한다. */
  function otaBridge() {
    try { return (typeof window.AndroidOtaBridge !== 'undefined' && window.AndroidOtaBridge) ? window.AndroidOtaBridge : null; } catch (e) { return null; }
  }

  function hasOtaBridge() {
    var b = otaBridge();
    return !!(b && typeof b.checkOtaNow === 'function');
  }

  function getLocalOtaInfo() {
    var info = { otaCode: APP_OTA_CODE, otaVersion: '', hasOta: false, otaForVersionCode: null };
    try {
      var b = otaBridge();
      if (b && typeof b.getOtaInfo === 'function') {
        var raw = b.getOtaInfo();
        var o = (typeof raw === 'string') ? JSON.parse(raw) : raw;
        if (o) {
          var localVer = getLocalVersionInfo();
          var forVer = (o.otaForVersionCode != null && o.otaForVersionCode !== '' && isFinite(Number(o.otaForVersionCode))) ? Number(o.otaForVersionCode) : null;
          // ota_for_version_code 비교: 현재 APK versionCode 용 OTA 일 때만 적용 (새 APK 면 android_asset 사용)
          var sameApk = (forVer == null || Number(localVer.versionCode) <= 0 || forVer === Number(localVer.versionCode));
          if (sameApk) {
            if (o.otaCode != null && isFinite(Number(o.otaCode)) && Number(o.otaCode) > 0) info.otaCode = Number(o.otaCode);
            info.otaVersion = String(o.otaVersion || '').replace(/^v/i, '').trim();
            info.hasOta = !!o.hasOta;
            info.otaForVersionCode = forVer;
          }
        }
      }
    } catch (e) {}
    return info;
  }

  function validateOtaFiles(files) {
    if (!files || typeof files !== 'object') return false;
    for (var i = 0; i < OTA_REQUIRED_FILES.length; i++) {
      var f = files[OTA_REQUIRED_FILES[i]];
      if (!f || typeof f !== 'object') return false;
      var url = String(f.url || '').trim();
      var sha = String(f.sha256 || '').trim().toLowerCase();
      if (!/^https:\/\//i.test(url)) return false;
      if (!/^[0-9a-f]{64}$/.test(sha)) return false;
    }
    return true;
  }

  function isOtaNewer(remote, local) {
    if (!remote) return false;
    var rc = (remote.otaCode != null && remote.otaCode !== '' && isFinite(Number(remote.otaCode))) ? Number(remote.otaCode) : 0;
    if (!(rc > 0)) return false;
    if (!validateOtaFiles(remote.otaFiles)) return false;
    var lv = local || getLocalVersionInfo();
    var localVerCode = Number(lv.versionCode) || 0;
    var minVer = (remote.otaMinVersionCode != null && remote.otaMinVersionCode !== '' && isFinite(Number(remote.otaMinVersionCode))) ? Number(remote.otaMinVersionCode) : 0;
    if (minVer > 0 && localVerCode > 0 && minVer > localVerCode) return false;   // otaMinVersionCode <= 현재 APK versionCode
    if (rc <= getLocalOtaInfo().otaCode) return false;                            // otaCode > 현재 otaCode
    return true;
  }

  function requestOtaCheck() {
    var b = otaBridge();
    if (!b || typeof b.checkOtaNow !== 'function') return false;
    try {
      b.checkOtaNow();
      otaState.checking = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  function otaReadyBannerText(version) {
    return '⚡ 새 버전(v' + version + ') 준비 완료!';
  }

  function renderOtaReadyBanner() {
    var el = document.getElementById('otaReadyBanner');
    if (!el) return '';
    if (!otaState.ready || otaState.dismissed) {
      el.classList.add('hidden');
      return '';
    }
    var txt = otaReadyBannerText(otaState.version);
    var t = document.getElementById('otaReadyBannerText');
    if (t) t.textContent = txt;
    var btn = document.getElementById('btnOtaApplyNow');
    if (btn) btn.textContent = OTA_APPLY_BTN_TEXT;
    el.classList.remove('hidden');
    return txt;
  }

  /** 네이티브(MainActivity)가 OTA 교체 완료 후 호출하는 콜백: window.__onOtaReady(otaVersion) */
  function onOtaReady(otaVersion) {
    var v = String(otaVersion == null ? '' : otaVersion).replace(/^v/i, '').trim();
    otaState.ready = true;
    otaState.version = v;
    otaState.checking = false;
    otaState.dismissed = false;
    updateState.otaReady = true;
    updateState.otaReadyVersion = v;
    renderOtaReadyBanner();
    renderUpdateDrawerSummary();
    return true;
  }
  window.__onOtaReady = function (otaVersion) { return onOtaReady(otaVersion); };

  function applyOtaNow() {
    if (!otaState.ready) return false;
    var b = otaBridge();
    try {
      if (b && typeof b.applyOtaNow === 'function') { b.applyOtaNow(); return true; }
    } catch (e) {}
    try { window.location.reload(); return true; } catch (e2) {}
    return false;
  }

  function dismissOtaReady() {
    otaState.dismissed = true;
    renderOtaReadyBanner();
    renderUpdateDrawerSummary();
    return true;
  }

  function renderUpdateDrawerSummary() {
    var el = document.getElementById('drawerUpdateSummary');
    if (!el) return;
    var local = getLocalVersionInfo();
    if (updateState.status === 'checking') {
      el.textContent = '최신 버전을 확인하는 중…';
    } else if (updateState.available && updateInfo) {
      el.textContent = '새 버전 v' + updateInfo.versionName + ' 있음';
    } else if (otaState.ready && !otaState.dismissed) {
      el.textContent = '⚡ 새 버전 v' + otaState.version + ' 준비 완료';
    } else if (updateState.otaAvailable && updateState.ota) {
      el.textContent = '⚡ 새 버전 v' + (updateState.ota.otaVersion || '') + ' 있음';
    } else if (updateState.status === 'error') {
      el.textContent = '업데이트 확인 실패'; 
    } else if (updateState.status === 'latest') {
      el.textContent = '현재 최신 버전 v' + local.versionName;
    } else {
      el.textContent = '현재 v' + local.versionName + ' · 최신 버전 확인';
    }
  }

  function checkForAppUpdate(trigger) {
    var manual = trigger === 'manual';
    if (updateCheckPromise) return updateCheckPromise;
    var local = getLocalVersionInfo();
    updateState.status = 'checking';
    updateState.error = null;
    updateState.message = '';
    updateState.local = local;
    renderUpdateDrawerSummary();
    updateCheckPromise = fetchUpdateCandidate().then(function (remote) {
      updateCheckPromise = null;
      if (!remote || !remote.versionName) throw new Error('버전 정보를 읽을 수 없어요.');
      updateState.checkedAt = Date.now();
      updateState.remote = remote;
      updateState.local = local;
      if (isUpdateNewer(remote, local)) {
        updateInfo = remote;
        updateState.available = true;
        updateState.status = 'available';
        renderUpdateDrawerSummary();
        var dismissed = updateState.dismissedVersion;
        var sameDismissed = dismissed != null && (
          (remote.versionCode != null && String(dismissed) === String(remote.versionCode)) ||
          String(dismissed) === String(remote.versionName));
        if (manual || !sameDismissed) showUpdateModal(remote);
        return { updateAvailable: true, remote: remote, local: local };
      }
      updateInfo = null;
      updateState.available = false;
      // ⚡ v2.1.0: 새 APK(versionCode > APP_VERSION_CODE)가 없으면 OTA 웹 번들 업데이트가 있는지 함께 확인한다.
      var otaCand = lastVersionJsonCandidate;
      var otaAvail = isOtaNewer(otaCand, local);
      updateState.otaAvailable = otaAvail;
      updateState.ota = otaAvail ? {
        otaCode: Number(otaCand.otaCode),
        otaVersion: String(otaCand.otaVersion || otaCand.versionName || ''),
        otaMinVersionCode: otaCand.otaMinVersionCode == null ? null : Number(otaCand.otaMinVersionCode),
        otaFiles: otaCand.otaFiles
      } : null;
      if (otaAvail) {
        otaState.available = true;
        otaState.remoteOtaCode = Number(otaCand.otaCode);
        otaState.remoteVersion = String(otaCand.otaVersion || otaCand.versionName || '');
        var ov = otaState.remoteVersion;
        if (manual) {
          var otaStarted = requestOtaCheck();
          var omsg = otaStarted
            ? ('⚡ 새 버전(v' + ov + ') 준비 중이에요…')
            : ('⚡ 새 버전(v' + ov + ')이 준비됐어요. APK 앱에서 자동으로 적용돼요.');
          updateState.status = 'ota';
          updateState.message = omsg;
          showTopAlertBanner(omsg);
          try { toast(omsg); } catch (e) {}
          renderUpdateDrawerSummary();
          return { updateAvailable: false, otaAvailable: true, ota: updateState.ota, remote: remote, local: local };
        }
        // 자동 확인: 브리지가 있으면 조용히 OTA 다운로드·검증을 요청한다 (완료 시 __onOtaReady → 상단 배너)
        requestOtaCheck();
        updateState.status = 'ota';
        renderUpdateDrawerSummary();
        return { updateAvailable: false, otaAvailable: true, ota: updateState.ota, remote: remote, local: local };
      }
      updateState.otaAvailable = false;
      updateState.ota = null;
      if (manual) {
        var msg = '현재 최신 버전(v' + local.versionName + ')이에요.';
        updateState.status = 'latest';
        updateState.message = msg;
        showTopAlertBanner(msg);
        try { toast(msg); } catch (e) {}
      } else {
        updateState.status = 'idle';
      }
      renderUpdateDrawerSummary();
      return { updateAvailable: false, remote: remote, local: local };
    }).then(null, function (err) {
      updateCheckPromise = null;
      updateState.status = 'error';
      updateState.error = err && err.message ? err.message : String(err);
      if (manual) {
        var em = '업데이트 확인에 실패했어요. 잠시 후 다시 시도해 주세요.';
        updateState.message = em;
        showTopAlertBanner(em);
        try { toast(em); } catch (e) {}
      }
      renderUpdateDrawerSummary();
      return { updateAvailable: false, error: updateState.error };
    });
    return updateCheckPromise;
  }

  function scheduleAutoUpdateCheck(delayMs) {
    if (updateAutoCheckScheduled) return false;
    updateAutoCheckScheduled = true;
    var d = (typeof delayMs === 'number' && isFinite(delayMs)) ? delayMs : UPDATE_AUTO_DELAY_MS;
    setTimeout(function () { checkForAppUpdate('auto'); }, d);
    return true;
  }

  function setUpdateProgressUI(pct, status, msg) {
    var n = Number(pct);
    if (!isFinite(n)) n = 0;
    n = Math.max(0, Math.min(100, Math.round(n)));
    updateState.progress = n;
    var bar = document.getElementById('updateProgressBar');
    if (bar && bar.style) bar.style.width = n + '%';
    var pctEl = document.getElementById('updateProgressPct');
    if (pctEl) pctEl.textContent = n + '%';
    var msgEl = document.getElementById('updateProgressMsg');
    if (msgEl && msg != null) msgEl.textContent = String(msg);
    return n;
  }

  function setUpdateMsg(msg, isErr) {
    var el = document.getElementById('updateModalMsg');
    if (!el) return '';
    var m = String(msg == null ? '' : msg);
    el.textContent = m;
    el.classList.toggle('error', !!isErr);
    return m;
  }

  function showUpdateModal(remote) {
    if (!remote) return false;
    var local = getLocalVersionInfo();
    var titleEl = document.getElementById('updateModalTitle');
    if (titleEl) titleEl.textContent = '새 버전 v' + remote.versionName + '가 나왔어요!';
    var subEl = document.getElementById('updateModalSub');
    if (subEl) subEl.textContent = '현재 v' + local.versionName + ' → 새 버전 v' + remote.versionName;
    var notesEl = document.getElementById('updateModalNotes');
    if (notesEl) {
      var lines = updateNotesLines(remote);
      var html = '';
      for (var i = 0; i < lines.length; i++) {
        html += '<div class="update-note">• ' + esc(lines[i]) + '</div>';
      }
      notesEl.innerHTML = html;
    }
    var pw = document.getElementById('updateProgressWrap');
    if (pw) pw.classList.add('hidden');
    setUpdateProgressUI(0, 'idle', '');
    setUpdateMsg('');
    updateDownloading = false;
    updateState.progress = 0;
    updateState.error = null;
    var btn = document.getElementById('btnUpdateNow');
    if (btn) { btn.disabled = false; btn.textContent = '지금 업데이트'; }
    var later = document.getElementById('btnUpdateLater');
    if (later) later.disabled = false;
    var modal = document.getElementById('updateModal');
    if (modal) modal.classList.remove('hidden');
    updateModalOpen = true;
    return true;
  }

  function isUpdateModalOpen() {
    return !!updateModalOpen;
  }

  function closeUpdateModal() {
    var m = document.getElementById('updateModal');
    if (m) m.classList.add('hidden');
    updateModalOpen = false;
    if (updateInfo) {
      updateState.dismissedVersion = (updateInfo.versionCode != null) ? updateInfo.versionCode : updateInfo.versionName;
    }
    return true;
  }

  function startApkUpdate() {
    if (!updateInfo) {
      setUpdateMsg('업데이트 정보가 없어요. 먼저 업데이트를 확인해 주세요.', true);
      return false;
    }
    if (updateDownloading) return false;
    var url = updateInfo.apkUrl || UPDATE_FALLBACK_APK_URL;
    var nb = window.NativeBridge;
    if (!nb || typeof nb.downloadAndInstallApk !== 'function') {
      updateState.status = 'error';
      updateState.error = 'APK 앱에서만 업데이트를 설치할 수 있어요.';
      var pw0 = document.getElementById('updateProgressWrap');
      if (pw0) pw0.classList.remove('hidden');
      setUpdateProgressUI(0, 'error', 'APK 앱에서만 업데이트를 설치할 수 있어요.');
      setUpdateMsg('APK 앱에서만 업데이트를 설치할 수 있어요.', true);
      return false;
    }
    updateDownloading = true;
    updateState.status = 'downloading';
    updateState.progress = 0;
    updateState.error = null;
    var pw = document.getElementById('updateProgressWrap');
    if (pw) pw.classList.remove('hidden');
    var btn = document.getElementById('btnUpdateNow');
    if (btn) { btn.disabled = true; btn.textContent = '다운로드 중…'; }
    setUpdateProgressUI(0, 'downloading', '다운로드를 준비하고 있어요…');
    setUpdateMsg('');
    try {
      nb.downloadAndInstallApk(url);
      return true;
    } catch (e) {
      updateDownloading = false;
      updateState.status = 'error';
      updateState.error = String(e && e.message ? e.message : e);
      if (btn) { btn.disabled = false; btn.textContent = '지금 업데이트'; }
      setUpdateProgressUI(0, 'error', '다운로드를 시작하지 못했어요: ' + updateState.error);
      return false;
    }
  }

  /** 네이티브(MainActivity)가 APK 다운로드 진행률을 알려 줄 때 호출하는 콜백 */
  function onApkDownloadProgress(pct, status, msg) {
    var st = String(status == null ? '' : status);
    setUpdateProgressUI(pct, st, msg || '');
    if (st === 'error') {
      updateDownloading = false;
      updateState.status = 'error';
      updateState.error = msg || '다운로드에 실패했어요.';
      var btn = document.getElementById('btnUpdateNow');
      if (btn) { btn.disabled = false; btn.textContent = '다시 시도'; }
      setUpdateMsg(updateState.error, true);
    } else if (st === 'downloaded') {
      updateState.status = 'downloaded';
      setUpdateProgressUI(100, 'downloaded', msg || '다운로드 완료! 설치 화면을 여는 중이에요…');
    } else if (st === 'permission') {
      updateState.status = 'permission';
      updateState.message = msg || '설치 권한 허용이 필요해요.';
      setUpdateMsg(updateState.message, false);
    } else if (st === 'install') {
      updateDownloading = false;
      updateState.status = 'install';
      updateState.message = msg || '설치 화면을 열었어요. [설치]를 눌러 주세요.';
      var b2 = document.getElementById('btnUpdateNow');
      if (b2) { b2.disabled = false; b2.textContent = '설치 화면 다시 열기'; }
      setUpdateMsg(updateState.message, false);
    } else {
      updateState.status = st || 'downloading';
    }
    return updateState;
  }
  window.__onApkDownloadProgress = function (pct, status, msg) {
    return onApkDownloadProgress(pct, status, msg);
  };

  function onDrawerUpdateClick() {
    closeDrawer();
    return checkForAppUpdate('manual');
  }

  /* ---------- 📢 v1.8.0: 업데이트 공지 모달 (#releaseNotesModal) ----------
   * 왼쪽 ☰ 드로어 `업데이트 공지` 버튼(#btnDrawerReleaseNotes)을 누르면 현재 버전(v1.9.0)의 주요 변경사항과
   * 최근 버전 이력(v1.7.4 · v1.7.3 ...)을 모달로 보여 준다. */
  function isReleaseNotesOpen() {
    return !!releaseNotesOpen;
  }

  function renderReleaseNotes() {
    var body = document.getElementById('releaseNotesBody');
    if (!body) return '';
    var cur = currentAppVersion();
    var html = '';
    APP_RELEASE_NOTES.forEach(function (rel, idx) {
      var isCurrent = idx === 0 || compareVersionNames(rel.version, cur) === 0;
      html += '<div class="rn-version' + (isCurrent ? ' current' : '') + '" data-rn-version="' + esc(rel.version) + '">' +
        '<div class="rn-head"><span class="rn-ver">v' + esc(rel.version) + '</span>' +
          (isCurrent ? '<span class="rn-now">현재 버전</span>' : '') +
          '<span class="rn-title">' + esc(rel.title || '') + '</span></div>' +
        '<ul class="rn-items">' + (rel.items || []).map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') + '</ul>' +
      '</div>';
    });
    body.innerHTML = html;
    return html;
  }

  function openReleaseNotes() {
    closeDrawer();
    renderReleaseNotes();
    var m = document.getElementById('releaseNotesModal');
    if (m) m.classList.remove('hidden');
    releaseNotesOpen = true;
    return true;
  }

  function closeReleaseNotes() {
    var m = document.getElementById('releaseNotesModal');
    if (m) m.classList.add('hidden');
    releaseNotesOpen = false;
    return true;
  }

  /* ============================================================
   * 14. 이벤트 / 타이머 / 초기화
   * ============================================================ */
  function bindEvents() {
    document.getElementById('btnRefresh').addEventListener('click', onRefreshClick);
    var detailWatchHeartBtn = document.getElementById('btnDetailWatchHeart');
    if (detailWatchHeartBtn) detailWatchHeartBtn.addEventListener('click', toggleDetailWatchHeart);
    document.getElementById('btnDetailRefresh').addEventListener('click', manualDetailRefresh);
    document.getElementById('btnBack').addEventListener('click', closeDetail);

    // ⚙️ v1.6.8: 차트 설정 버튼 · 모달 탭/토글/ⓘ/초기화/확인 · 차트하단 컨트롤바
    var csBtn = document.getElementById('chartSettingsBtn');
    if (csBtn) csBtn.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); openChartSettings(); });
    // 📈 v2.2.0: 분봉 선 ↔ 캔들 전환 버튼
    var msBtn = document.getElementById('chartStyleBtn');
    if (msBtn) msBtn.addEventListener('click', function (e) { if (e && e.stopPropagation) e.stopPropagation(); toggleMinuteStyle(); });
    var csClose = document.getElementById('btnChartSettingsClose');
    if (csClose) csClose.addEventListener('click', closeChartSettings);
    var csReset = document.getElementById('btnChartSettingsReset');
    if (csReset) csReset.addEventListener('click', resetChartSettingsPending);
    var csOk = document.getElementById('btnChartSettingsOk');
    if (csOk) csOk.addEventListener('click', confirmChartSettings);
    var csModal = document.getElementById('chartSettingsModal');
    if (csModal) csModal.addEventListener('click', function (e) { if (e.target === csModal) closeChartSettings(); });
    var csTabs = document.getElementById('chartSettingsTabs');
    if (csTabs) csTabs.addEventListener('click', function (e) {
      var tab = e.target && e.target.closest ? e.target.closest('[data-cs-tab]') : null;
      if (tab) setChartSettingsTab(tab.getAttribute('data-cs-tab'));
    });
    var csBody = document.getElementById('chartSettingsBody');
    if (csBody) csBody.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var info = t.closest('.cs-info');
      if (info) { toggleChartSettingInfo(info.getAttribute('data-cs-info')); return; }
      var sw = t.closest('.cs-switch');
      if (sw) { toggleChartSettingPending(sw.getAttribute('data-cs-toggle')); return; }
    });
    [['btnChartZoomIn', chartZoomIn], ['btnChartZoomOut', chartZoomOut], ['btnChartShiftLeft', chartShiftLeft],
     ['btnChartShiftRight', chartShiftRight], ['btnChartReset', chartResetView]].forEach(function (pair) {
      var b = document.getElementById(pair[0]);
      if (b) b.addEventListener('click', function () { pair[1](); });
    });

    document.getElementById('btnNewCategory').addEventListener('click', toggleNewCategory);
    document.getElementById('btnNewCategoryCreate').addEventListener('click', submitNewCategory);
    document.getElementById('btnNewCategoryCancel').addEventListener('click', function () { closeNewCategory(); });
    var newCatInput = document.getElementById('newCategoryInput');
    newCatInput.addEventListener('input', function () { setNewCategoryError(''); });
    newCatInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitNewCategory();
      } else if (e.key === 'Escape') {
        closeNewCategory();
      }
    });
    document.getElementById('detailAction').addEventListener('click', onDetailActionClick);

    document.getElementById('qtyMinus').addEventListener('click', function () {
      var v = paperQty();
      var el = document.getElementById('tradeQty');
      if (el) el.value = String(Math.max(1, v - 1));
      tradeEditSource = 'qty';
      syncAmountFromQty();
      updateTradeUI();
    });
    document.getElementById('qtyPlus').addEventListener('click', function () {
      var v = paperQty();
      var el = document.getElementById('tradeQty');
      if (el) el.value = String(v + 1);
      tradeEditSource = 'qty';
      syncAmountFromQty();
      updateTradeUI();
    });
    // 수량을 바꾸면 금액 = 단가 × 수량 으로 자동 갱신
    document.getElementById('tradeQty').addEventListener('input', function () {
      tradeEditSource = 'qty';
      syncAmountFromQty();
      updateTradeUI();
    });
    // 주문 단가(희망 매수가·매도가) 직접 입력 — ⏱ v2.1.6: 즉시 체결 모드에서는 입력 무시(현재 시세 고정)
    document.getElementById('paperPriceInput').addEventListener('input', function () {
      if (orderMode !== 'reserved') {
        var pNow = document.getElementById('paperPriceInput');
        var qNow = currentCode ? quotes[currentCode] : null;
        if (pNow && qNow && qNow.price != null) pNow.value = fmtTradePriceInput(qNow.price);
        tradePriceEdited = false;
        if (tradeEditSource === 'amount') syncQtyFromAmount(); else syncAmountFromQty();
        updateTradeUI();
        return;
      }
      tradePriceEdited = true;
      if (tradeEditSource === 'amount') syncQtyFromAmount(); else syncAmountFromQty();
      updateTradeUI();
    });
    // ‘현재가’ 버튼 → 현재가로 복귀
    document.getElementById('btnPriceNow').addEventListener('click', function () {
      tradePriceEdited = false;
      var q = currentCode ? quotes[currentCode] : null;
      var pEl = document.getElementById('paperPriceInput');
      if (pEl && q && q.price != null) pEl.value = fmtTradePriceInput(q.price);
      if (tradeEditSource === 'amount') syncQtyFromAmount(); else syncAmountFromQty();
      updateTradeUI();
      setTradeMsg('주문 단가를 현재가로 되돌렸어요', '');
    });
    // 주문 금액을 입력하면 수량 = floor(금액 ÷ 단가) 로 자동 계산
    document.getElementById('paperAmountInput').addEventListener('input', function () {
      tradeEditSource = 'amount';
      syncQtyFromAmount();
      updateTradeUI();
    });
    var quickPcts = [['btnQuick10', 10], ['btnQuick25', 25], ['btnQuick50', 50], ['btnQuickMax', 100]];
    quickPcts.forEach(function (pair) {
      var b = document.getElementById(pair[0]);
      if (b) b.addEventListener('click', function () { applyTradeQuickPct(pair[1]); });
    });
    var heldAllBtn = document.getElementById('btnTradeHeldAll');
    if (heldAllBtn) heldAllBtn.addEventListener('click', function () { applyTradeHeldAll(); });
    document.getElementById('btnPaperBuy').addEventListener('click', function () { doPaperTrade('buy'); });
    document.getElementById('btnPaperSell').addEventListener('click', function () { doPaperTrade('sell'); });
    // ⏳ v1.8.0: 주문 방식(즉시 체결 | 예약 주문) · 예약 매도 조건(목표가 이상 익절 | 지정가 이하 손절)
    var btnTradeModeInstant = document.getElementById('btnTradeModeInstant');
    if (btnTradeModeInstant) btnTradeModeInstant.addEventListener('click', function () { setOrderMode('instant'); });
    var btnTradeModeReserved = document.getElementById('btnTradeModeReserved');
    if (btnTradeModeReserved) btnTradeModeReserved.addEventListener('click', function () { setOrderMode('reserved'); });
    var btnReserveTakeProfit = document.getElementById('btnReserveTakeProfit');
    if (btnReserveTakeProfit) btnReserveTakeProfit.addEventListener('click', function () { setSellReserveKind('takeProfit'); });
    var btnReserveStopLoss = document.getElementById('btnReserveStopLoss');
    if (btnReserveStopLoss) btnReserveStopLoss.addEventListener('click', function () { setSellReserveKind('stopLoss'); });
    // 예약 주문 취소·수정 버튼(모의투자 화면 카드 · 상세 주문 카드 아래 공통)
    [['paperPendingOrdersList'], ['tradePendingOrders']].forEach(function (pair) {
      var listEl = document.getElementById(pair[0]);
      if (listEl) listEl.addEventListener('click', function (e) {
        /* 🔗 v2.1.9: 예약 주문 종목명을 누르면 해당 종목 상세로 이동 */
        var slEl = e && e.target && e.target.closest ? e.target.closest('[data-sl-code]') : null;
        if (slEl) { onStockLinkClick(e); return; }
        var editBtn = e && e.target && e.target.closest ? e.target.closest('[data-edit-order]') : null;
        if (editBtn) { openPendingOrderEdit(editBtn.getAttribute('data-edit-order')); return; }   // ✏️ v2.1.5: 예약 주문 수정
        var btn = e && e.target && e.target.closest ? e.target.closest('[data-cancel-order]') : null;
        if (btn) cancelPendingOrder(btn.getAttribute('data-cancel-order'));
      });
    });
    // ✏️ v2.1.5: 예약 주문 수정 모달 (#orderEditModal) — 닫기 · 배경 · 저장 · 취소 · 단가/수량 바꾸면 주문금액 미리보기
    var btnOrderEditClose = document.getElementById('btnOrderEditClose');
    if (btnOrderEditClose) btnOrderEditClose.addEventListener('click', closePendingOrderEdit);
    var orderEditModalEl = document.getElementById('orderEditModal');
    if (orderEditModalEl) orderEditModalEl.addEventListener('click', function (e) {
      if (e.target === orderEditModalEl) closePendingOrderEdit();
    });
    var orderEditBodyEl = document.getElementById('orderEditBody');
    if (orderEditBodyEl) {
      orderEditBodyEl.addEventListener('click', function (e) {
        var t = e && e.target;
        if (!t || !t.closest) return;
        if (t.closest('[data-sl-code]')) { onStockLinkClick(e); return; }   // 🔗 v2.1.9: 예약 주문 수정 모달의 종목명 → 종목 상세
        if (t.closest('#btnOrderEditSave')) { submitPendingOrderEdit(); return; }
        if (t.closest('#btnOrderEditCancel')) { closePendingOrderEdit(); return; }
      });
      orderEditBodyEl.addEventListener('input', function (e) {
        var t = e && e.target;
        if (t && (t.id === 'orderEditPrice' || t.id === 'orderEditQty')) updateOrderEditPreview();
      });
      orderEditBodyEl.addEventListener('keydown', function (e) {
        if (e && e.key === 'Enter') { if (e.preventDefault) e.preventDefault(); submitPendingOrderEdit(); }
      });
    }
    // 🤖 v2.0.0: AI 매매 가이드라인 — 종목 상세 상단 버튼 · 모달 · 다시 분석 · 원터치(매수 예약/매도 예약/알림 설정)
    var btnAiTradeGuide = document.getElementById('btnAiTradeGuide');
    if (btnAiTradeGuide) btnAiTradeGuide.addEventListener('click', openAiTradeGuide);
    var btnAiGuideClose = document.getElementById('btnAiGuideClose');
    if (btnAiGuideClose) btnAiGuideClose.addEventListener('click', closeAiTradeGuide);
    var aiTradeGuideModalEl = document.getElementById('aiTradeGuideModal');
    if (aiTradeGuideModalEl) aiTradeGuideModalEl.addEventListener('click', function (e) {
      if (e.target === aiTradeGuideModalEl) closeAiTradeGuide();
    });
    var btnAiGuideRefresh = document.getElementById('btnAiGuideRefresh');
    if (btnAiGuideRefresh) btnAiGuideRefresh.addEventListener('click', function () { runAiTradeGuideAnalysis(); });
    var aiGuideBodyEl = document.getElementById('aiGuideBody');
    if (aiGuideBodyEl) aiGuideBodyEl.addEventListener('click', onAiGuideBodyClick);
    var btnAiAutoSetup = document.getElementById('btnAiAutoSetup');
    if (btnAiAutoSetup) btnAiAutoSetup.addEventListener('click', openAiAutoSetup);
    var aiAutoSetupBoxEl = document.getElementById('aiAutoSetupBox');
    if (aiAutoSetupBoxEl) aiAutoSetupBoxEl.addEventListener('click', onAiAutoSetupBoxClick);
    // 🐜 v2.0.0 · v2.0.1: 내 개미 정보 (왼쪽 ☰ 드로어 · 미국 주식 아래 구분선 바로 뒤 · 모의투자 버튼 바로 위 · Lv.N 배지) → #antProfileModal
    var btnDrawerAntProfile = document.getElementById('btnDrawerAntProfile');
    if (btnDrawerAntProfile) btnDrawerAntProfile.addEventListener('click', openAntProfile);
    var btnAntProfileClose = document.getElementById('btnAntProfileClose');
    if (btnAntProfileClose) btnAntProfileClose.addEventListener('click', closeAntProfile);
    var antProfileModalEl = document.getElementById('antProfileModal');
    if (antProfileModalEl) antProfileModalEl.addEventListener('click', function (e) {
      if (e.target === antProfileModalEl) closeAntProfile();
    });
    var antProfileBodyEl = document.getElementById('antProfileBody');
    if (antProfileBodyEl) {
      antProfileBodyEl.addEventListener('click', onAntNickClick);
      antProfileBodyEl.addEventListener('keydown', onAntNickKeydown);
    }
    // 👑 v2.0.6: 관리자 대시보드 전용 모달 — 드로어 맨 아래 `👑 관리자` 버튼(admin3240 만 표시) → #adminDashboardModal
    var btnDrawerAdminEl = document.getElementById('btnDrawerAdmin');
    if (btnDrawerAdminEl) btnDrawerAdminEl.addEventListener('click', openAdminDashboard);
    var btnAdminDashCloseEl = document.getElementById('btnAdminDashClose');
    if (btnAdminDashCloseEl) btnAdminDashCloseEl.addEventListener('click', closeAdminDashboard);
    var adminDashModalEl = document.getElementById('adminDashboardModal');
    if (adminDashModalEl) adminDashModalEl.addEventListener('click', function (e) {
      if (e.target === adminDashModalEl) closeAdminDashboard();
    });
    var adminDashBodyEl = document.getElementById('adminDashboardBody');
    if (adminDashBodyEl) adminDashBodyEl.addEventListener('click', onAdminDashClick);
    // 📌 v2.1.3: 📌 공지사항 — 드로어 버튼 → #noticeBoardModal · 닫기/배경 · 공지 작성(관리자) · 본문 위임
    var btnDrawerNotice = document.getElementById('btnDrawerNotice');
    if (btnDrawerNotice) btnDrawerNotice.addEventListener('click', openNoticeBoard);
    var btnNoticeClose = document.getElementById('btnNoticeClose');
    if (btnNoticeClose) btnNoticeClose.addEventListener('click', closeBoard);
    var btnNoticeWrite = document.getElementById('btnNoticeWrite');
    if (btnNoticeWrite) btnNoticeWrite.addEventListener('click', openBoardWrite);
    var noticeModalEl = document.getElementById('noticeBoardModal');
    if (noticeModalEl) noticeModalEl.addEventListener('click', function (e) {
      if (e.target === noticeModalEl) closeBoard();
    });
    var noticeTabsEl = document.getElementById('noticeTabs');
    if (noticeTabsEl) noticeTabsEl.addEventListener('click', onBoardTabsClick);
    var noticeBodyEl = document.getElementById('noticeBody');
    if (noticeBodyEl) {
      noticeBodyEl.addEventListener('click', onBoardBodyClick);
      noticeBodyEl.addEventListener('change', onBoardBodyChange);
    }
    // 💬 v2.0.4: 자유게시판 — 드로어 버튼 → #boardModal · 닫기/배경 · 글쓰기 · 말머리 탭 · 목록/상세/글쓰기 위임
    var btnDrawerBoard = document.getElementById('btnDrawerBoard');
    if (btnDrawerBoard) btnDrawerBoard.addEventListener('click', openBoard);
    var btnBoardClose = document.getElementById('btnBoardClose');
    if (btnBoardClose) btnBoardClose.addEventListener('click', closeBoard);
    var btnBoardWrite = document.getElementById('btnBoardWrite');
    if (btnBoardWrite) btnBoardWrite.addEventListener('click', openBoardWrite);
    var boardModalEl = document.getElementById('boardModal');
    if (boardModalEl) boardModalEl.addEventListener('click', function (e) {
      if (e.target === boardModalEl) closeBoard();
    });
    var boardTabsEl = document.getElementById('boardTabs');
    if (boardTabsEl) boardTabsEl.addEventListener('click', onBoardTabsClick);
    var boardBodyEl = document.getElementById('boardBody');
    if (boardBodyEl) {
      boardBodyEl.addEventListener('click', onBoardBodyClick);
      boardBodyEl.addEventListener('change', onBoardBodyChange);   // 📷 v2.0.9: 숨겨진 파일 입력에서 사진 선택
    }
    /* 📷 v2.0.9: 사진 크게 보기 라이트박스 닫기 — ✕ 버튼 · 배경 탭 */
    var boardPhotoViewerEl = document.getElementById('boardPhotoViewer');
    if (boardPhotoViewerEl) boardPhotoViewerEl.addEventListener('click', function (e) {
      if (e.target === boardPhotoViewerEl || (e.target && e.target.id === 'btnBoardPhotoViewerClose')) closeBoardPhotoViewer();
    });
    // 💬 v2.1.5: 실시간 채팅 — 드로어 버튼 → #chatModal · 닫기/배경 · 새로고침 · 본문/입력창 위임 · 사진 선택 · 엔터 전송
    var btnDrawerChatEl = document.getElementById('btnDrawerChat');
    if (btnDrawerChatEl) btnDrawerChatEl.addEventListener('click', openChat);
    var btnChatCloseEl = document.getElementById('btnChatClose');
    if (btnChatCloseEl) btnChatCloseEl.addEventListener('click', closeChat);
    var btnChatRefreshEl = document.getElementById('btnChatRefresh');
    if (btnChatRefreshEl) btnChatRefreshEl.addEventListener('click', function () { loadChatMessages(true); });
    var chatModalEl = document.getElementById('chatModal');
    if (chatModalEl) chatModalEl.addEventListener('click', function (e) { if (e.target === chatModalEl) closeChat(); });
    var chatBodyEl = document.getElementById('chatBody');
    if (chatBodyEl) chatBodyEl.addEventListener('click', onChatBodyClick);
    var chatComposerEl = document.getElementById('chatComposer');
    if (chatComposerEl) chatComposerEl.addEventListener('click', onChatComposerClick);
    var chatPhotoInputEl = document.getElementById('chatPhotoInput');
    if (chatPhotoInputEl) chatPhotoInputEl.addEventListener('change', onChatPhotoChange);
    var chatInputEl = document.getElementById('chatInput');
    if (chatInputEl) chatInputEl.addEventListener('keydown', function (e) {
      if (e && e.key === 'Enter') { if (e.preventDefault) e.preventDefault(); submitChatMessage(); }
    });
    // 🏆 v2.0.6: 수익률 랭킹 — 드로어 커뮤니티 영역 버튼 → #rankModal · 닫기 · 배경 · 새로고침 · 행 탭 → 개미 프로필
    var btnDrawerRankEl = document.getElementById('btnDrawerRank');
    if (btnDrawerRankEl) btnDrawerRankEl.addEventListener('click', openRanking);
    var btnRankCloseEl = document.getElementById('btnRankClose');
    if (btnRankCloseEl) btnRankCloseEl.addEventListener('click', closeRanking);
    var btnRankRefreshEl = document.getElementById('btnRankRefresh');
    if (btnRankRefreshEl) btnRankRefreshEl.addEventListener('click', function () { loadRanking(); });
    var rankModalEl = document.getElementById('rankModal');
    if (rankModalEl) rankModalEl.addEventListener('click', function (e) { if (e.target === rankModalEl) closeRanking(); });
    var rankBodyEl = document.getElementById('rankBody');
    if (rankBodyEl) rankBodyEl.addEventListener('click', onRankBodyClick);
    // ⚔️ v2.0.9: 주간 모의투자 리그 — 드로어 `💬 자유게시판` 바로 밑 버튼 → #weeklyLeagueModal · 닫기 · 배경 · 새로고침 · 행 탭 → 개미 프로필
    var btnDrawerWeeklyEl = document.getElementById('btnDrawerWeekly');
    if (btnDrawerWeeklyEl) btnDrawerWeeklyEl.addEventListener('click', openWeeklyLeague);
    var btnWeeklyCloseEl = document.getElementById('btnWeeklyLeagueClose');
    if (btnWeeklyCloseEl) btnWeeklyCloseEl.addEventListener('click', closeWeeklyLeague);
    var btnWeeklyRefreshEl = document.getElementById('btnWeeklyLeagueRefresh');
    if (btnWeeklyRefreshEl) btnWeeklyRefreshEl.addEventListener('click', function () { loadWeeklyLeague(); });
    var weeklyModalEl = document.getElementById('weeklyLeagueModal');
    if (weeklyModalEl) weeklyModalEl.addEventListener('click', function (e) { if (e.target === weeklyModalEl) closeWeeklyLeague(); });
    var weeklyBodyEl = document.getElementById('weeklyLeagueBody');
    if (weeklyBodyEl) weeklyBodyEl.addEventListener('click', onWeeklyLeagueBodyClick);
    // 🐜 v2.0.6: 다른 개미 프로필 모달 — 닫기 · 배경 · 열림 중 이전 모달 위에 표시
    var btnAntUserCloseEl = document.getElementById('btnAntUserProfileClose');
    if (btnAntUserCloseEl) btnAntUserCloseEl.addEventListener('click', closeOtherAntProfile);
    var antUserModalEl = document.getElementById('antUserProfileModal');
    if (antUserModalEl) antUserModalEl.addEventListener('click', function (e) { if (e.target === antUserModalEl) closeOtherAntProfile(); });
    // 📰 v2.0.0: 종목 상세 최신 관련 뉴스 피드 — 행 탭 → 원문 링크 열기
    var detailNewsBodyEl = document.getElementById('detailNewsBody');
    if (detailNewsBodyEl) detailNewsBodyEl.addEventListener('click', onDetailNewsClick);
    // 🗓️ v2.0.1: 공모주 일정 — 드로어 버튼(`📅 수익률 캘린더` 바로 아래) → #ipoScheduleModal · 새로고침 · 닫기
    var btnDrawerIpoSchedule = document.getElementById('btnDrawerIpoSchedule');
    if (btnDrawerIpoSchedule) btnDrawerIpoSchedule.addEventListener('click', onDrawerIpoScheduleClick);
    var btnIpoScheduleClose = document.getElementById('btnIpoScheduleClose');
    if (btnIpoScheduleClose) btnIpoScheduleClose.addEventListener('click', closeIpoSchedule);
    var ipoScheduleModalEl = document.getElementById('ipoScheduleModal');
    if (ipoScheduleModalEl) ipoScheduleModalEl.addEventListener('click', function (e) {
      if (e.target === ipoScheduleModalEl) closeIpoSchedule();
    });
    var btnIpoScheduleRefresh = document.getElementById('btnIpoScheduleRefresh');
    if (btnIpoScheduleRefresh) btnIpoScheduleRefresh.addEventListener('click', function () { refreshIpoSchedule(); });
    var ipoScheduleBodyEl = document.getElementById('ipoScheduleBody');
    if (ipoScheduleBodyEl) ipoScheduleBodyEl.addEventListener('click', onIpoScheduleBodyClick);
    // 🔔 v1.8.0: 종목 상세 목표가 알림 설정·해제
    var btnPriceAlertSet = document.getElementById('btnPriceAlertSet');
    if (btnPriceAlertSet) btnPriceAlertSet.addEventListener('click', setPriceAlertFromUI);
    var btnPriceAlertClear = document.getElementById('btnPriceAlertClear');
    if (btnPriceAlertClear) btnPriceAlertClear.addEventListener('click', clearPriceAlertFromUI);

    document.getElementById('btnSeedMinus50').addEventListener('click', function () { onSeedClick(-500000); });
    document.getElementById('btnSeedMinus100').addEventListener('click', function () { onSeedClick(-1000000); });
    document.getElementById('btnSeedMinus500').addEventListener('click', function () { onSeedClick(-5000000); });
    document.getElementById('btnSeedMinus1000').addEventListener('click', function () { onSeedClick(-10000000); });
    document.getElementById('btnSeed50').addEventListener('click', function () { onSeedClick(500000); });
    document.getElementById('btnSeed100').addEventListener('click', function () { onSeedClick(1000000); });
    document.getElementById('btnSeed500').addEventListener('click', function () { onSeedClick(5000000); });
    document.getElementById('btnSeed1000').addEventListener('click', function () { onSeedClick(10000000); });
    document.getElementById('btnSeedClear').addEventListener('click', clearPendingCharge);
    document.getElementById('btnSeedConfirm').addEventListener('click', confirmSeedCharge);
    document.getElementById('btnPaperReset').addEventListener('click', onPaperResetClick);

    document.getElementById('btnMenu').addEventListener('click', function () { toggleDrawer(); });
    document.getElementById('btnDrawerClose').addEventListener('click', closeDrawer);
    document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);
    document.getElementById('btnDrawerKR').addEventListener('click', function () { onDrawerMarketClick('KR'); });
    document.getElementById('btnDrawerUS').addEventListener('click', function () { onDrawerMarketClick('US'); });
    document.getElementById('btnDrawerPaper').addEventListener('click', onDrawerPaperClick);
    // 💸 v2.0.8: 드로어 수수료·세금 반영 토글(#btnDrawerPaperFee) 제거 — 바인딩 없음
    // 📊 v1.9.0: 매매 성과 리포트 — 드로어 버튼 → 전용 상세 모달(#paperReportModal) · 필터·닫기
    var btnDrawerReport = document.getElementById('btnDrawerReport');
    if (btnDrawerReport) btnDrawerReport.addEventListener('click', onDrawerReportClick);
    // 📅 v1.10.2: 수익률 캘린더 — 드로어 버튼 → 전용 모달(#pnlCalendarModal)
    var btnDrawerPnlCalendar = document.getElementById('btnDrawerPnlCalendar');
    if (btnDrawerPnlCalendar) btnDrawerPnlCalendar.addEventListener('click', onDrawerPnlCalendarClick);
    var btnPnlCalClose = document.getElementById('btnPnlCalClose');
    if (btnPnlCalClose) btnPnlCalClose.addEventListener('click', closePnlCalendar);
    var pnlCalendarModalEl = document.getElementById('pnlCalendarModal');
    if (pnlCalendarModalEl) pnlCalendarModalEl.addEventListener('click', function (e) {
      if (e.target === pnlCalendarModalEl) closePnlCalendar();
    });
    var btnPnlCalPrevMonth = document.getElementById('btnPnlCalPrevMonth');
    if (btnPnlCalPrevMonth) btnPnlCalPrevMonth.addEventListener('click', function () { onPnlCalendarMonthShift(-1); });
    var btnPnlCalNextMonth = document.getElementById('btnPnlCalNextMonth');
    if (btnPnlCalNextMonth) btnPnlCalNextMonth.addEventListener('click', function () { onPnlCalendarMonthShift(1); });
    var pnlCalendarGridEl = document.getElementById('pnlCalendarGrid');
    if (pnlCalendarGridEl) pnlCalendarGridEl.addEventListener('click', onPnlCalendarGridClick);
    // 💧 v1.10.2: 물타기 · 평단가 계산기 — 드로어 버튼 · 상세 주문 카드 `💧 물타기 계산` · 모달 입력/모드/빠른 버튼/적용
    var btnDrawerAvgDown = document.getElementById('btnDrawerAvgDown');
    if (btnDrawerAvgDown) btnDrawerAvgDown.addEventListener('click', onDrawerAvgDownClick);
    var btnAvgDownFromTrade = document.getElementById('btnAvgDownFromTrade');
    if (btnAvgDownFromTrade) btnAvgDownFromTrade.addEventListener('click', openAvgDownFromDetail);
    var btnAvgDownClose = document.getElementById('btnAvgDownClose');
    if (btnAvgDownClose) btnAvgDownClose.addEventListener('click', closeAvgDownModal);
    var avgDownModalEl = document.getElementById('avgDownModal');
    if (avgDownModalEl) avgDownModalEl.addEventListener('click', function (e) {
      if (e.target === avgDownModalEl) closeAvgDownModal();
    });
    var avgDownModeMap = [['btnAvgDownModeQty', 'qty'], ['btnAvgDownModeAmt', 'amount']];
    avgDownModeMap.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener('click', function () { setAvgDownMode(pair[1]); });
    });
    ['avgDownQty', 'avgDownAvg', 'avgDownPrice', 'avgDownAddQty', 'avgDownAddAmt'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('input', function () { updateAvgDownResultsUI(); });
    });
    var avgDownQuickQtyEl = document.getElementById('avgDownQuickQty');
    if (avgDownQuickQtyEl) avgDownQuickQtyEl.addEventListener('click', function (e) {
      var b = e && e.target && e.target.closest ? e.target.closest('[data-avg-qty]') : null;
      if (b) onAvgDownQuickQty(b.getAttribute('data-avg-qty'));
    });
    var avgDownQuickAmtEl = document.getElementById('avgDownQuickAmt');
    if (avgDownQuickAmtEl) avgDownQuickAmtEl.addEventListener('click', function (e) {
      var b = e && e.target && e.target.closest ? e.target.closest('[data-avg-amt]') : null;
      if (b) onAvgDownQuickAmt(b.getAttribute('data-avg-amt'));
    });
    var avgDownPickSel = document.getElementById('avgDownHoldingSelect');
    if (avgDownPickSel) avgDownPickSel.addEventListener('change', function (e) {
      var v = e && e.target ? e.target.value : (avgDownPickSel.value || '');
      onAvgDownPickChange(v);
    });
    var btnAvgDownApply = document.getElementById('btnAvgDownApply');
    if (btnAvgDownApply) btnAvgDownApply.addEventListener('click', applyAvgDownToTrade);
    var btnPaperReportClose = document.getElementById('btnPaperReportClose');
    if (btnPaperReportClose) btnPaperReportClose.addEventListener('click', closePaperReport);
    var paperReportModalEl = document.getElementById('paperReportModal');
    if (paperReportModalEl) paperReportModalEl.addEventListener('click', function (e) {
      if (e.target === paperReportModalEl) closePaperReport();
    });
    var prFilterMap = [
      ['prPeriodAll', function () { setPaperReportPeriod('all'); }],
      ['prPeriodMonth', function () { setPaperReportPeriod('month'); }],
      ['prPeriod7d', function () { setPaperReportPeriod('7d'); }],
      ['prMarketAll', function () { setPaperReportMarket('all'); }],
      ['prMarketKr', function () { setPaperReportMarket('kr'); }],
      ['prMarketUs', function () { setPaperReportMarket('us'); }]
    ];
    prFilterMap.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener('click', pair[1]);
    });
    document.getElementById('btnDrawerTheme').addEventListener('click', toggleColorTheme);
    // 🔄 v1.7.3: 인앱 업데이트 — 드로어 `앱 업데이트 확인` 버튼 · #updateModal 버튼
    var btnDrawerUpdate = document.getElementById('btnDrawerUpdate');
    if (btnDrawerUpdate) btnDrawerUpdate.addEventListener('click', onDrawerUpdateClick);
    // 📢 v1.8.0: 업데이트 공지 버튼 · 모달 닫기
    var btnDrawerReleaseNotes = document.getElementById('btnDrawerReleaseNotes');
    if (btnDrawerReleaseNotes) btnDrawerReleaseNotes.addEventListener('click', openReleaseNotes);
    var btnReleaseNotesClose = document.getElementById('btnReleaseNotesClose');
    if (btnReleaseNotesClose) btnReleaseNotesClose.addEventListener('click', closeReleaseNotes);
    var releaseNotesModalEl = document.getElementById('releaseNotesModal');
    if (releaseNotesModalEl) releaseNotesModalEl.addEventListener('click', function (e) {
      if (e.target === releaseNotesModalEl) closeReleaseNotes();
    });
    var btnUpdateLater = document.getElementById('btnUpdateLater');
    if (btnUpdateLater) btnUpdateLater.addEventListener('click', function () { closeUpdateModal(); });
    var btnUpdateNow = document.getElementById('btnUpdateNow');
    if (btnUpdateNow) btnUpdateNow.addEventListener('click', startApkUpdate);
    var updateModalEl = document.getElementById('updateModal');
    if (updateModalEl) updateModalEl.addEventListener('click', function (e) {
      if (e.target === updateModalEl && !updateDownloading) closeUpdateModal();
    });
    // ⚡ v2.1.0: OTA 준비 완료 상단 배너 — [지금 적용](webView.reload) · 닫기(다음 실행 시 자동 적용)
    var btnOtaApplyNow = document.getElementById('btnOtaApplyNow');
    if (btnOtaApplyNow) btnOtaApplyNow.addEventListener('click', applyOtaNow);
    var btnOtaApplyLater = document.getElementById('btnOtaApplyLater');
    if (btnOtaApplyLater) btnOtaApplyLater.addEventListener('click', dismissOtaReady);
    document.getElementById('btnTopBgm').addEventListener('click', function () { toggleBgm(); });   // v1.6.0: 상단바 빠른 BGM ON/OFF
    // 🎶 v2.0.7: 상단 통합 알약 왼쪽 #btnBgmPicker → 곡 선택 모달 · 닫기 · 🔁 릴레이 스위치 · ⏭ 다음 곡 · 곡 선택
    var _btnBgmPicker = document.getElementById('btnBgmPicker');
    if (_btnBgmPicker) _btnBgmPicker.addEventListener('click', openBgmPicker);
    var _btnBgmPickerClose = document.getElementById('btnBgmPickerClose');
    if (_btnBgmPickerClose) _btnBgmPickerClose.addEventListener('click', closeBgmPicker);
    var _bgmPickerModal = document.getElementById('bgmPickerModal');
    if (_bgmPickerModal) _bgmPickerModal.addEventListener('click', function (e) {
      if (e.target === _bgmPickerModal) closeBgmPicker();
    });
    var _btnBgmRelay = document.getElementById('btnBgmRelay');
    if (_btnBgmRelay) _btnBgmRelay.addEventListener('click', function () { toggleBgmRelay(); });
    var _btnBgmNext = document.getElementById('btnBgmNext');
    if (_btnBgmNext) _btnBgmNext.addEventListener('click', function () { nextBgmTrack(); });
    var _bgmTrackList = document.getElementById('bgmTrackList');
    if (_bgmTrackList) _bgmTrackList.addEventListener('click', function (e) {
      var btn = e && e.target && e.target.closest ? e.target.closest('[data-bgm-track]') : null;
      if (!btn) return;
      selectBgmTrack(Number(btn.getAttribute('data-bgm-track')));
    });
    // 🐜 v1.6.0: 개미굴 도우미 — 드로어 맨 아래 버튼 · 모달 닫기 · 빠른 질문 칩 · 질문 입력/전송
    document.getElementById('btnDrawerHelper').addEventListener('click', openHelper);
    document.getElementById('btnHelperClose').addEventListener('click', closeHelper);
    document.getElementById('helperModal').addEventListener('click', function (e) {
      if (e.target === document.getElementById('helperModal')) closeHelper();
    });
    document.getElementById('btnHelperChipSummary').addEventListener('click', function () { askHelper('내 모의투자 요약'); });
    document.getElementById('btnHelperChipRsi').addEventListener('click', function () { askHelper('RSI·과열 주의란?'); });
    document.getElementById('btnHelperChipLevels').addEventListener('click', function () { askHelper('지지선·저항선 보는 법'); });
    document.getElementById('btnHelperChipHistory').addEventListener('click', function () { askHelper('거래내역·초기화 방법'); });
    document.getElementById('btnHelperChipBgm').addEventListener('click', function () { askHelper('BGM·목소리 변경'); });
    document.getElementById('btnHelperSend').addEventListener('click', submitHelperInput);
    document.getElementById('helperInput').addEventListener('keydown', function (e) {
      if (e && (e.key === 'Enter' || e.keyCode === 13)) {
        if (e.preventDefault) e.preventDefault();
        submitHelperInput();
      }
    });
    // 🔑 v1.6.1: Gemini API 키 설정 패널 · 🎤 음성 질문 · 🔊 답변 음성 ON/OFF
    document.getElementById('btnHelperKeyToggle').addEventListener('click', function () { toggleHelperKeyBox(); });
    document.getElementById('btnHelperKeySave').addEventListener('click', saveHelperApiKeyFromInput);
    document.getElementById('btnHelperKeyClear').addEventListener('click', clearHelperApiKey);
    document.getElementById('helperApiKeyInput').addEventListener('keydown', function (e) {
      if (e && (e.key === 'Enter' || e.keyCode === 13)) {
        if (e.preventDefault) e.preventDefault();
        saveHelperApiKeyFromInput();
      }
    });
    document.getElementById('helperKeyLink').addEventListener('click', function (e) {
      if (e && e.preventDefault) e.preventDefault();
      openHelperKeyUrl();
    });
    document.getElementById('btnHelperMic').addEventListener('click', startHelperVoiceInput);
    document.getElementById('btnHelperTts').addEventListener('click', toggleHelperTts);
    document.getElementById('btnPaperBack').addEventListener('click', function () { setActiveTab('watch'); });
    document.getElementById('btnDrawerAlerts').addEventListener('click', function () { toggleAlertPanel(); });
    document.getElementById('btnDrawerAlerts').addEventListener('keydown', function (e) {
      if (e && (e.key === 'Enter' || e.key === ' ' || e.keyCode === 13 || e.keyCode === 32)) {
        if (e.preventDefault) e.preventDefault();
        toggleAlertPanel();
      }
    });
    // v1.6.4: 🔇 알림 설정 행 오른쪽 🔔 — 독립 음소거 토글 버튼 (e.stopPropagation 으로 패널 열림/닫힘과 분리)
    document.getElementById('btnGlobalMute').addEventListener('click', function (e) { toggleGlobalMute(e); });
    document.getElementById('btnAlertsClose').addEventListener('click', function () { toggleAlertPanel(false); });
    document.getElementById('btnAlertKR').addEventListener('click', function () { onAlertMarketToggle('KR'); });
    document.getElementById('btnAlertUS').addEventListener('click', function () { onAlertMarketToggle('US'); });
    // 📈 v1.8.0: 관심종목 급등락(±5%) 알림 ON/OFF
    var btnAlertSurge = document.getElementById('btnAlertSurge');
    if (btnAlertSurge) btnAlertSurge.addEventListener('click', toggleSurgeAlert);
    // 🔔 v1.9.0: 백그라운드 시세 감시 ON/OFF
    var btnAlertBgWatch = document.getElementById('btnAlertBgWatch');
    if (btnAlertBgWatch) btnAlertBgWatch.addEventListener('click', toggleBgWatch);
    document.getElementById('btnAlertPerm').addEventListener('click', requestAlertPermission);
    document.getElementById('btnVoiceFemale').addEventListener('click', function () { setVoiceGender('female'); });
    document.getElementById('btnVoiceMale').addEventListener('click', function () { setVoiceGender('male'); });
    document.getElementById('alertVolumeRange').addEventListener('input', function () {
      setAlertVolume(document.getElementById('alertVolumeRange').value);
    });
    document.getElementById('bgmVolumeRange').addEventListener('input', function () {
      setBgmVolume(document.getElementById('bgmVolumeRange').value);
    });

    document.getElementById('segTabs').addEventListener('click', function (e) {
      var seg = e.target.closest ? e.target.closest('.seg') : null;
      if (!seg) return;
      var tab = seg.getAttribute('data-tab');
      if (!tab) return;
      if (activeTab === 'paper') { setPaperSubTab(tab); return; }
      if (tab !== activeTab) setActiveTab(tab);
    });

    document.getElementById('tfTabs').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.tf') : null;
      if (!btn) return;
      var tf = btn.getAttribute('data-tf');
      if (!TF_CONFIG[tf] || tf === currentTf) return;
      currentTf = tf;
      setTfTabs(tf);
      loadChartForTf(tf, false);
    });

    document.getElementById('stockList').addEventListener('click', function (e) {
      var gdel = e.target.closest ? e.target.closest('[data-gdel]') : null;
      if (gdel) {
        askDeleteGroup(gdel.getAttribute('data-gdel'));
        return;
      }
      var goSearch = e.target.closest ? e.target.closest('[data-goto-search]') : null;
      if (goSearch) {
        setActiveTab('search');
        return;
      }
      var del = e.target.closest ? e.target.closest('[data-del]') : null;
      if (del) {
        askDelete(del.getAttribute('data-del'), del.getAttribute('data-delgroup'));
        return;
      }
      var card = e.target.closest ? e.target.closest('.card') : null;
      if (card) openDetail(card.getAttribute('data-code'));
    });

    document.getElementById('gainersList').addEventListener('click', onGainersClick);
    document.getElementById('losersList').addEventListener('click', onLosersClick);   // v1.6.6: 오늘 급락주

    document.getElementById('btnNewsRefresh').addEventListener('click', onNewsRefreshClick);
    document.getElementById('btnNewsMore').addEventListener('click', toggleNewsMore);
    document.getElementById('newsList').addEventListener('click', onNewsListClick);
    document.getElementById('picksList').addEventListener('click', onPicksClick);
    document.getElementById('paperHoldings').addEventListener('click', onPaperHoldingsClick);
    document.getElementById('paperTotalSummaryCard').addEventListener('click', openPaperDetailModal);
    document.getElementById('btnPaperDetailClose').addEventListener('click', closePaperDetailModal);
    document.getElementById('paperDetailModal').addEventListener('click', function (e) {
      if (e.target === document.getElementById('paperDetailModal')) closePaperDetailModal();
    });
    document.getElementById('paperDetailList').addEventListener('click', onPaperDetailListClick);
    // 🔗 v2.1.9: 종목명 클릭 → 종목 상세 이동 — 매매 성과 리포트 · 수익률 캘린더 일별 상세 · 물타기 계산기 · AI 가이드
    ['paperReportBody', 'pnlCalDayDetail', 'avgDownStockHead', 'aiGuideStock'].forEach(function (sid) {
      var slHost = document.getElementById(sid);
      if (slHost) slHost.addEventListener('click', onStockLinkClick);
    });
    document.getElementById('paperHistoryCard').addEventListener('click', openTradeHistoryModal);
    document.getElementById('btnTradeHistoryClose').addEventListener('click', closeTradeHistoryModal);
    document.getElementById('tradeHistoryModal').addEventListener('click', function (e) {
      if (e.target === document.getElementById('tradeHistoryModal')) closeTradeHistoryModal();
    });
    var tradeHistoryListEl = document.getElementById('tradeHistoryList');
    if (tradeHistoryListEl) tradeHistoryListEl.addEventListener('click', onTradeHistoryListClick);   // ✏️ v2.1.5: 거래내역 종목 탭 → 종목 상세
    document.getElementById('btnThPrevMonth').addEventListener('click', function () { onTradeHistoryMonthShift(-1); });
    document.getElementById('btnThNextMonth').addEventListener('click', function () { onTradeHistoryMonthShift(1); });
    document.getElementById('btnThFilterAll').addEventListener('click', function () { onTradeHistoryFilterClick('all'); });
    document.getElementById('btnThFilterBuy').addEventListener('click', function () { onTradeHistoryFilterClick('buy'); });
    document.getElementById('btnThFilterSell').addEventListener('click', function () { onTradeHistoryFilterClick('sell'); });
    document.getElementById('btnPaperMarketKR').addEventListener('click', function () { onPaperMarketClick('KR'); });
    document.getElementById('btnPaperMarketUS').addEventListener('click', function () { onPaperMarketClick('US'); });

    document.getElementById('btnThemeBack').addEventListener('click', closeTheme);
    document.getElementById('themeActions').addEventListener('click', onThemeActionsClick);
    document.getElementById('themeList').addEventListener('click', onThemeListClick);
    var hotThemeCardEl = document.getElementById('hotThemeCard');
    if (hotThemeCardEl) hotThemeCardEl.addEventListener('click', onHotThemeClick);

    var input = document.getElementById('searchInput');
    input.addEventListener('input', onSearchInput);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (searchTimer) clearTimeout(searchTimer);
        var q = input.value.trim();
        if (q) doSearch(q);
        try { input.blur(); } catch (err) {}
      }
    });
    input.addEventListener('blur', function () {
      // 키보드가 내려가며 포커스 이동으로 조상(html/body/#app) scrollTop 이 밀린 경우 되돌린다.
      resetAncestorScroll();
      setTimeout(resetAncestorScroll, 0);
      setTimeout(resetAncestorScroll, 120);
    });
    document.addEventListener('focusout', function () {
      resetAncestorScroll();
      setTimeout(resetAncestorScroll, 0);
    });
    document.getElementById('searchClear').addEventListener('click', function () {
      clearSearch();
      try { input.focus(); } catch (err) {}
    });
    document.getElementById('searchResults').addEventListener('click', onSearchResultsClick);

    document.getElementById('modalCancel').addEventListener('click', function () { closeModal(false); });
    document.getElementById('modalOk').addEventListener('click', onModalOkClick);
    var modalInputEl = document.getElementById('modalInput');
    if (modalInputEl) modalInputEl.addEventListener('input', onModalInputChange);
    document.getElementById('modal').addEventListener('click', function (e) {
      if (e.target === document.getElementById('modal')) closeModal(false);
    });
    document.getElementById('ocmCancel').addEventListener('click', function () { closeOrderConfirm(false); });
    document.getElementById('ocmOk').addEventListener('click', function () { closeOrderConfirm(true); });
    document.getElementById('orderConfirmModal').addEventListener('click', function (e) {
      if (e.target === document.getElementById('orderConfirmModal')) closeOrderConfirm(false);
    });

    window.addEventListener('resize', function () {
      resetAncestorScroll(); // 키보드 표시/숨김(adjustResize) 때도 조상 스크롤 고정
      if (chartState && isDetailActive()) drawChart();
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && appActive) {
        refreshQuotes(); refreshIndices();
        refreshPaperQuotesIfHeld(false);
        if (Date.now() - news.fetchedAt > NEWS_INTERVAL_MS) refreshNews(false);
        if (Date.now() - picks.fetchedAt > PICKS_INTERVAL_MS) loadPicks(false);
      }
    });
  }

  function startTimers() {
    if (timersStarted) return;
    timersStarted = true;
    // v1.6.8: 관심종목 시세·지수 3초 자동 갱신 (요청 중복은 quotePromise / indicesPromise 가드)
    setInterval(function () {
      if (!appActive || document.hidden) return;
      refreshQuotes();
      refreshIndices();
    }, QUOTE_INTERVAL_MS);

    // 💼 메인 모의투자 현황 카드 — 5초마다 보유 종목 시세·환율 자동 갱신(어느 탭이든)
    setInterval(function () {
      if (!appActive || document.hidden) return;
      refreshPaperQuotesIfHeld(false);
    }, PAPER_SUMMARY_INTERVAL_MS);

    // 📰 관심 종목 실시간 뉴스 — 30초마다 자동 갱신
    setInterval(function () {
      if (!appActive || document.hidden) return;
      refreshNews(false);
    }, NEWS_INTERVAL_MS);

    // 🔥 오늘의 추천 종목 — 15초마다 자동 갱신
    setInterval(function () {
      if (!appActive || document.hidden) return;
      loadPicks(false);
    }, PICKS_INTERVAL_MS);

    // v1.6.8: 상세 화면(분봉·호가·현재가) + 급등/급락주 + 모의투자 보조 타이머 — 3초마다
    setInterval(function () {
      if (!appActive || document.hidden) return;
      if (currentSegTab() === 'gainers' && !isDetailActive()) loadGainers(false);
      if (currentSegTab() === 'losers' && !isDetailActive()) loadLosers(false);
      if (activeTab === 'paper' && !isDetailActive()) refreshPaperQuotes();
      if (isDetailActive() && currentCode) {
        refreshDetailFast();
        var e = dailyCache[currentCode];
        if (!e || (Date.now() - e.fetchedAt) > DAILY_TTL_MS) {
          ensureDaily(currentCode, true).then(function () {
            if (!isDetailActive() || currentCode !== e_code_safe()) return;
            renderAllDetailPanels();
            if (currentTf === 'day' && dailyCache[currentCode] && dailyCache[currentCode].candles) {
              prepareChart(currentCode, 'day', dailyCache[currentCode].candles);
              updateChartInfo(null);
            }
          }, function () { dailyError[currentCode] = true; renderAllDetailPanels(); });
        }
      }
      ensureAllDaily(false);
    }, DETAIL_REFRESH_INTERVAL_MS);

    // ⏱️ v1.6.8: 봉 카운트다운 설정이 켜져 있을 때 1초마다 배지 숫자 갱신
    setInterval(function () {
      if (!appActive || document.hidden) return;
      if (chartState && isDetailActive() && isChartSettingOn('candleCountdown')) drawChart();
    }, 1000);
  }
  // (타이머 콜백에서 현재 코드를 안전하게 읽기 위한 헬퍼)
  function e_code_safe() { return currentCode; }

  // v1.6.1: 네이티브 음성 인식 결과/오류 콜백 (MainActivity.onActivityResult · startHelperVoiceInput)
  window.__onHelperVoiceResult = function (text) { return onHelperVoiceResult(text); };
  window.__onHelperVoiceError = function (msg) { return onHelperVoiceError(msg); };

  /* ============================================================
   * 🗓️ v2.0.1: 공모주 일정 (#ipoScheduleModal · 왼쪽 ☰ 드로어 `🗓️ 공모주 일정` 바로 아래 —
   *   `📅 수익률 캘린더` 아래)
   *  - 데이터: https://raw.githubusercontent.com/tutle001-cell/gaemigul-releases/main/ipo.json
   *    (매일 오전 8:00 자동 동기화 · 확정 공시/증권신고서 기준 · status: today_sub | today_list | upcoming | closed)
   *  - 캐시 버스터(?t=) · 타임아웃 안전 처리(nativeFetch 20초 + 자체 12초) · localStorage 캐시로 드로어 배지 유지
   *  - 섹션 1 `오늘 청약 · 상장`(today_sub 빨강 `청약 중` / today_list 파랑 `오늘 상장`)
   *  - 섹션 2 `예정 공모주`(다음 청약일 순)
   * ============================================================ */
  function ipoStr(v) {
    if (v == null) return '';
    var s = String(v).trim();
    return (s === '-' || s === 'null' || s === 'undefined') ? '' : s;
  }

  function normalizeIpoItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var name = ipoStr(raw.name);
    if (!name) return null;
    var status = ipoStr(raw.status);
    if (['today_sub', 'today_list', 'upcoming', 'closed'].indexOf(status) < 0) status = 'upcoming';
    return {
      name: name,
      offeringPrice: ipoStr(raw.offeringPrice),
      bandPrice: ipoStr(raw.bandPrice),
      subscriptionStart: ipoStr(raw.subscriptionStart),
      subscriptionEnd: ipoStr(raw.subscriptionEnd),
      listingDate: ipoStr(raw.listingDate),
      underwriter: ipoStr(raw.underwriter),
      demandRatio: ipoStr(raw.demandRatio),
      lockupRatio: ipoStr(raw.lockupRatio),
      status: status
    };
  }

  function parseIpoSchedule(text) {
    var data = null;
    try { data = (typeof text === 'string') ? JSON.parse(text) : text; } catch (e) { return null; }
    if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return null;
    var items = [];
    data.items.forEach(function (r) {
      var it = normalizeIpoItem(r);
      if (it) items.push(it);
    });
    return { updatedAt: ipoStr(data.updatedAt), items: items };
  }

  function parseIpoYmd(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ipoStr(str));
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { y: y, m: mo, d: d };
  }

  // '2027-01-13' → '01.13(수)' (opts.year → '2027.01.13(수)')
  function fmtIpoDate(str, opts) {
    var p = parseIpoYmd(str);
    if (!p) return '';
    var dow = ['일', '월', '화', '수', '목', '금', '토'][new Date(p.y, p.m - 1, p.d).getDay()];
    var md = pad2(p.m) + '.' + pad2(p.d);
    if (opts && opts.year) md = p.y + '.' + md;
    return md + '(' + dow + ')';
  }

  function fmtIpoDateShort(str) {
    var p = parseIpoYmd(str);
    if (!p) return '';
    return pad2(p.m) + '.' + pad2(p.d);
  }

  // '2027-01-13' ~ '2027-01-14' → '01.13(수) ~ 01.14(목)' / short: '01.13~01.14'
  function fmtIpoDateRange(start, end, short) {
    var a = parseIpoYmd(start), b = parseIpoYmd(end);
    if (!a && !b) return '';
    if (a && b) {
      if (ipoStr(start) === ipoStr(end)) return short ? fmtIpoDateShort(start) : fmtIpoDate(start);
      if (short) {
        if (a.y === b.y) return pad2(a.m) + '.' + pad2(a.d) + '~' + pad2(b.m) + '.' + pad2(b.d);
        return a.y + '.' + pad2(a.m) + '.' + pad2(a.d) + '~' + b.y + '.' + pad2(b.m) + '.' + pad2(b.d);
      }
      if (a.y === b.y) return pad2(a.m) + '.' + pad2(a.d) + fmtIpoDate(start).slice(5) + ' ~ ' + fmtIpoDate(end);
      return fmtIpoDate(start) + ' ~ ' + fmtIpoDate(end);
    }
    return fmtIpoDate(start || end);
  }

  // '2026-12-27T19:32:00+09:00' → '2026.12.27 19:32'
  function fmtIpoUpdatedAt(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(ipoStr(str));
    if (!m) return '';
    return m[1] + '.' + m[2] + '.' + m[3] + ' ' + m[4] + ':' + m[5];
  }

  function ipoTodayItems() {
    return (ipoScheduleState.items || []).filter(function (it) {
      return it.status === 'today_sub' || it.status === 'today_list';
    });
  }

  function ipoUpcomingItems() {
    var arr = (ipoScheduleState.items || []).filter(function (it) { return it.status === 'upcoming'; });
    return arr.slice().sort(function (a, b) {
      var x = a.subscriptionStart || '9999-99-99', y = b.subscriptionStart || '9999-99-99';
      if (x < y) return -1;
      if (x > y) return 1;
      return 0;
    });
  }

  function ipoTodayCardHtml(it) {
    var isList = it.status === 'today_list';
    var badge = isList ? '<span class="ipo-badge list">오늘 상장</span>' : '<span class="ipo-badge sub">청약 중</span>';
    var priceCls = isList ? 'blue' : 'gold';
    var priceTxt = '공모가 미정';
    if (it.offeringPrice) priceTxt = (isList ? '공모가 ' : '확정 ') + it.offeringPrice;
    else if (it.bandPrice) priceTxt = '희망 ' + it.bandPrice;
    var rows = '';
    if (!isList) {
      rows += '<div class="ipo-row"><span class="ipo-row-l">청약일</span><span class="ipo-row-v">' + esc(fmtIpoDateRange(it.subscriptionStart, it.subscriptionEnd) || '—') + '</span></div>';
      rows += '<div class="ipo-row"><span class="ipo-row-l">상장 예정</span><span class="ipo-row-v gold">' + esc(fmtIpoDate(it.listingDate) || '미정') + '</span></div>';
    } else {
      rows += '<div class="ipo-row"><span class="ipo-row-l">상장일</span><span class="ipo-row-v gold">' + esc(fmtIpoDate(it.listingDate) || '오늘') + '</span></div>';
      if (it.subscriptionStart) {
        rows += '<div class="ipo-row"><span class="ipo-row-l">청약일</span><span class="ipo-row-v">' + esc(fmtIpoDateRange(it.subscriptionStart, it.subscriptionEnd)) + '</span></div>';
      }
    }
    rows += '<div class="ipo-row"><span class="ipo-row-l">주관 증권사</span><span class="ipo-row-v">' + esc(it.underwriter || '—') + '</span></div>';
    rows += '<div class="ipo-row"><span class="ipo-row-l">기관 경쟁률</span><span class="ipo-row-v">' + esc((it.demandRatio || '미확정') + ' · 의무보유 확약 ' + (it.lockupRatio || '—')) + '</span></div>';
    return '<div class="ipo-card today ' + (isList ? 'today-list' : 'today-sub') + '" data-ipo-status="' + esc(it.status) + '" data-ipo-name="' + esc(it.name) + '">' +
      '<div class="ipo-card-top">' + badge + '<span class="ipo-name">' + esc(it.name) + '</span><span class="ipo-price ' + priceCls + '">' + esc(priceTxt) + '</span></div>' +
      '<div class="ipo-rows">' + rows + '</div>' +
      ipoAiEvalBlockHtml(it) +
    '</div>';
  }

  function ipoUpcomingCardHtml(it) {
    var priceCls = 'muted';
    var priceTxt = '공모가 미정';
    if (it.offeringPrice) { priceTxt = '확정 ' + it.offeringPrice; priceCls = 'gold'; }
    else if (it.bandPrice) { priceTxt = '희망 ' + it.bandPrice; priceCls = 'gold'; }
    var sub = '청약 ' + (fmtIpoDateRange(it.subscriptionStart, it.subscriptionEnd, true) || '미정');
    if (it.listingDate) sub += ' · 상장 ' + fmtIpoDate(it.listingDate);
    if (it.underwriter) sub += ' · 주관: ' + it.underwriter;
    var meta = '기관 경쟁률: ' + (it.demandRatio || '미확정');
    if (it.lockupRatio) meta += ' · 의무보유 확약: ' + it.lockupRatio;
    return '<div class="ipo-card upcoming" data-ipo-name="' + esc(it.name) + '">' +
      '<div class="ipo-card-top"><span class="ipo-name">' + esc(it.name) + '</span><span class="ipo-price ' + priceCls + '">' + esc(priceTxt) + '</span></div>' +
      '<div class="ipo-card-sub">' + esc(sub) + '</div>' +
      '<div class="ipo-card-meta">' + esc(meta) + '</div>' +
      ipoAiEvalBlockHtml(it) +
    '</div>';
  }

  function renderDrawerIpoScheduleBadge() {
    var badge = document.getElementById('drawerIpoTodayBadge');
    var sum = document.getElementById('drawerIpoSummary');
    var today = ipoTodayItems();
    if (badge) {
      if (today.length) {
        badge.textContent = '오늘 ' + today.length + '건';
        badge.classList.remove('hidden');
      } else {
        badge.textContent = '';
        badge.classList.add('hidden');
      }
    }
    if (sum) {
      if (today.length) {
        var names = today.slice(0, 2).map(function (i) { return i.name; }).join(' · ');
        sum.textContent = names + (today.length > 2 ? ' 외' : '') + ' · 오늘 청약·상장';
      } else {
        var up = ipoUpcomingItems();
        if (up.length) {
          var f = up[0];
          var when = fmtIpoDate(f.subscriptionStart);
          sum.textContent = '다음 청약 ' + (when || '예정') + ' · ' + f.name + (up.length > 1 ? ' 외 ' + (up.length - 1) + '건' : '');
        } else if (ipoScheduleState.status === 'loading') {
          sum.textContent = '공모주 일정 불러오는 중…';
        } else if (ipoScheduleState.status === 'error') {
          sum.textContent = '공모주 일정 불러오기 실패';
        } else {
          sum.textContent = '공모주 청약 · 상장 일정';
        }
      }
    }
  }

  function renderIpoSchedule() {
    var body = document.getElementById('ipoScheduleBody');
    var upd = document.getElementById('ipoScheduleUpdatedAt');
    var refreshBtn = document.getElementById('btnIpoScheduleRefresh');
    if (refreshBtn) {
      refreshBtn.disabled = !!ipoScheduleState.loading;
      if (ipoScheduleState.loading) {
        refreshBtn.setAttribute('disabled', 'disabled');
      } else if (typeof refreshBtn.removeAttribute === 'function') {
        refreshBtn.removeAttribute('disabled');
      } else {
        refreshBtn.setAttribute('disabled', null);
      }
    }
    if (upd) {
      var base = ipoScheduleState.updatedAt ? ('마지막 업데이트 ' + fmtIpoUpdatedAt(ipoScheduleState.updatedAt)) : '업데이트 시각 —';
      upd.textContent = ipoScheduleState.loading ? (base + ' · 새로고침 중…') : base;
    }
    renderDrawerIpoScheduleBadge();
    if (!body) return;
    var items = ipoScheduleState.items || [];
    if (ipoScheduleState.loading && !items.length) {
      body.innerHTML = '<div class="ipo-sched-state" id="ipoSchedLoading">공모주 일정을 불러오는 중이에요…</div>';
      return;
    }
    if (ipoScheduleState.status === 'error') {
      body.innerHTML = '<div class="ipo-sched-state" id="ipoSchedError">' +
        '<div class="ipo-sched-error-title">' + esc(ipoScheduleState.error || '공모주 일정을 불러오지 못했어요.') + '</div>' +
        '<div class="ipo-sched-error-sub">네트워크 연결을 확인하고 다시 시도해 주세요.</div>' +
        '<button type="button" id="btnIpoScheduleRetry" class="ipo-retry-btn">↻ 다시 시도</button>' +
      '</div>';
      return;
    }
    if (!items.length) {
      body.innerHTML = '<div class="ipo-sched-state" id="ipoSchedEmpty">등록된 공모주 일정이 없어요.<br>매일 오전 8:00에 최신 일정으로 업데이트돼요.</div>';
      return;
    }
    var today = ipoTodayItems();
    var upcoming = ipoUpcomingItems();
    var html = '';
    html += '<div class="ipo-sec-head"><span class="ipo-sec-title">오늘 청약 · 상장</span>' +
      (today.length ? '<span class="ipo-sec-count">' + today.length + '건</span>' : '') + '</div>';
    if (today.length) {
      today.forEach(function (it) { html += ipoTodayCardHtml(it); });
    } else {
      html += '<div class="ipo-sched-empty" id="ipoTodayEmpty">오늘 청약·상장 종목이 없어요</div>';
    }
    html += '<div class="ipo-sec-head"><span class="ipo-sec-title">예정 공모주</span>' +
      (upcoming.length ? '<span class="ipo-sec-count">' + upcoming.length + '건</span>' : '') + '</div>';
    if (upcoming.length) {
      upcoming.forEach(function (it) { html += ipoUpcomingCardHtml(it); });
    } else {
      html += '<div class="ipo-sched-empty" id="ipoUpcomingEmpty">예정된 공모주 일정이 없어요</div>';
    }
    body.innerHTML = html;
  }

  function loadIpoScheduleCache() {
    try {
      var raw = localStorage.getItem(IPO_SCHEDULE_CACHE_KEY);
      if (!raw) return;
      var p = parseIpoSchedule(raw);
      if (p && p.items.length) {
        ipoScheduleState.items = p.items;
        ipoScheduleState.updatedAt = p.updatedAt;
        ipoScheduleState.status = 'ready';
      }
    } catch (e) {}
  }

  function saveIpoScheduleCache() {
    try {
      localStorage.setItem(IPO_SCHEDULE_CACHE_KEY, JSON.stringify({
        updatedAt: ipoScheduleState.updatedAt, items: ipoScheduleState.items
      }));
    } catch (e) {}
  }

  function fetchIpoScheduleText() {
    var url = IPO_SCHEDULE_URL + '?t=' + String(Date.now());
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(new Error('요청 시간 초과'));
      }, IPO_SCHEDULE_TIMEOUT_MS);
      nativeFetch(url).then(function (text) {
        if (settled) return;
        settled = true;
        try { clearTimeout(timer); } catch (e) {}
        resolve(text);
      }, function (err) {
        if (settled) return;
        settled = true;
        try { clearTimeout(timer); } catch (e) {}
        reject(err || new Error('네트워크 오류'));
      });
    });
  }

  function loadIpoSchedule(force) {
    var now = Date.now();
    var fresh = ipoScheduleState.fetchedAt > 0 && (now - ipoScheduleState.fetchedAt) < IPO_SCHEDULE_TTL_MS;
    if (!force && fresh && ipoScheduleState.status === 'ready') return Promise.resolve(ipoScheduleState);
    if (ipoSchedulePromise) return ipoSchedulePromise;
    ipoScheduleState.loading = true;
    ipoScheduleState.error = '';
    if (!ipoScheduleState.items.length) ipoScheduleState.status = 'loading';
    renderIpoSchedule();
    ipoSchedulePromise = fetchIpoScheduleText().then(function (text) {
      ipoSchedulePromise = null;
      var parsed = parseIpoSchedule(text);
      if (!parsed) {
        ipoScheduleState.loading = false;
        ipoScheduleState.status = 'error';
        ipoScheduleState.error = '공모주 일정을 읽지 못했어요.';
        renderIpoSchedule();
        return ipoScheduleState;
      }
      ipoScheduleState.items = parsed.items;
      ipoScheduleState.updatedAt = parsed.updatedAt;
      ipoScheduleState.fetchedAt = Date.now();
      ipoScheduleState.loading = false;
      ipoScheduleState.status = parsed.items.length ? 'ready' : 'empty';
      ipoScheduleState.error = '';
      saveIpoScheduleCache();
      renderIpoSchedule();
      return ipoScheduleState;
    }, function () {
      ipoSchedulePromise = null;
      ipoScheduleState.loading = false;
      ipoScheduleState.status = 'error';
      ipoScheduleState.error = '공모주 일정을 불러오지 못했어요.';
      renderIpoSchedule();
      return ipoScheduleState;
    });
    return ipoSchedulePromise;
  }

  function refreshIpoSchedule() {
    return loadIpoSchedule(true);
  }

  function maybeRefreshIpoSchedule() {
    if (ipoScheduleState.loading) return;
    var now = Date.now();
    if (ipoScheduleState.fetchedAt > 0 && (now - ipoScheduleState.fetchedAt) < IPO_SCHEDULE_TTL_MS) return;
    loadIpoSchedule(false);
  }

  function isIpoScheduleOpen() { return !!ipoScheduleState.open; }

  function openIpoSchedule() {
    var el = document.getElementById('ipoScheduleModal');
    if (!el) return false;
    ipoScheduleState.open = true;
    el.classList.remove('hidden');
    renderIpoSchedule();
    loadIpoSchedule(false);
    return true;
  }

  function closeIpoSchedule() {
    ipoScheduleState.open = false;
    var el = document.getElementById('ipoScheduleModal');
    if (el) el.classList.add('hidden');
  }

  function onDrawerIpoScheduleClick() {
    closeDrawer();
    return openIpoSchedule();
  }

  /* ---------- 🤖 v2.0.2: 공모주 AI 평가 (#ipoScheduleModal 카드별 `🤖 AI 평가`) ----------
   *  - Gemini API 키가 등록되어 있을 때만 사용할 수 있다 (키 없으면 안내 + `🔑 API 키 설정하러 가기`).
   *  - 공모주 카드의 공개 정보(name·offeringPrice·bandPrice·청약일·상장일·주관사·기관 경쟁률·의무보유 확약·status)만
   *    Gemini 에 보내 종합 의견 배지 + 핵심 포인트 2~3줄을 받아 카드 아래 인라인으로 표시한다.
   *  - 예상 상장가·목표 수익률 예측은 절대 요구하지 않는다(참고 정보).
   * ============================================================ */
  var IPO_AI_KEY_MSG = 'Gemini API 키를 등록해야 AI 공모주 평가를 사용할 수 있어요.';
  var IPO_AI_DISCLAIMER = '※ 공개된 공모 조건·수요예측 정보 기반 AI 참고용 분석이며, 청약 여부와 투자 판단의 책임은 본인에게 있습니다.';
  var IPO_AI_SYSTEM = [
    "당신은 주식 공모주 앱 '개미굴'의 AI 공모주 평가 분석가입니다.",
    '첨부된 JSON(공모주 공개 정보: name · offeringPrice · bandPrice · subscriptionStart · subscriptionEnd · listingDate · underwriter · demandRatio · lockupRatio · status)만 근거로 한국어 평가를 만드세요.',
    '반드시 아래 키를 가진 JSON 객체 하나만 출력하고, 코드블록·설명 문장을 붙이지 마세요.',
    '{"badge":"수급 양호 · 청약 고려"|"보통 · 신중 검토"|"수요예측 발표 전","tone":"good"|"neutral"|"wait","points":["…","…","…"]}',
    'badge 는 반드시 위 세 문구 중 하나만 쓰고, tone 은 badge 에 맞춰 good(수급 양호 · 청약 고려) / neutral(보통 · 신중 검토) / wait(수요예측 발표 전) 중 하나를 쓰세요.',
    'demandRatio(기관 경쟁률)가 비어 있으면 수요예측 결과가 아직 공시되지 않은 것이므로 badge 는 "수요예측 발표 전", tone 은 "wait" 로 하고 확정 후 재확인을 권고하세요.',
    'points 는 핵심 포인트 정확히 2~3줄: ① 확정 공모가(offeringPrice) 또는 희망 공모 밴드(bandPrice) 위치, ② 기관 경쟁률(demandRatio)·의무보유 확약 비율(lockupRatio)이 있으면 그 수치와 의미, 없으면 확정 후 재확인 권고, ③ 스팩(SPAC) 여부(이름에 스팩이 들어가는지 포함)·주관 증권사(underwriter) 참고사항.',
    '절대 예상 상장가·목표 수익률·주가 예측을 쓰지 마세요. 청약을 권유하는 단정적 표현도 피하고 참고 정보로만 표현하세요.'
  ].join('\n');
  var ipoAiEvalState = {};      // key(이름|청약시작일) -> { status: 'locked'|'loading'|'ready'|'error', data: {...}, error: '' }
  var ipoAiEvalSeq = {};        // key -> 요청 순번

  function ipoItemKey(it) { return (it && it.name ? it.name : '') + '|' + (it && it.subscriptionStart ? it.subscriptionStart : ''); }

  function findIpoItemByKey(key) {
    var items = ipoScheduleState.items || [];
    for (var i = 0; i < items.length; i++) {
      if (ipoItemKey(items[i]) === key) return items[i];
    }
    return null;
  }

  function ipoAiInputJson(it) {
    return {
      name: ipoStr(it.name), offeringPrice: ipoStr(it.offeringPrice), bandPrice: ipoStr(it.bandPrice),
      subscriptionStart: ipoStr(it.subscriptionStart), subscriptionEnd: ipoStr(it.subscriptionEnd),
      listingDate: ipoStr(it.listingDate), underwriter: ipoStr(it.underwriter),
      demandRatio: ipoStr(it.demandRatio), lockupRatio: ipoStr(it.lockupRatio), status: ipoStr(it.status)
    };
  }

  function ipoAiPayloadForGemini(it) {
    return {
      systemInstruction: { parts: [{ text: IPO_AI_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(ipoAiInputJson(it)) }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 800, responseMimeType: 'application/json' }
    };
  }

  function parseIpoAiJson(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return null;
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    s = s.slice(a, b + 1);
    try {
      var o = JSON.parse(s);
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : null;
    } catch (e) { return null; }
  }

  function ipoAiToneFromBadge(badge) {
    var s = String(badge || '');
    if (/발표 전|미확정|발표전|확정 후/.test(s)) return 'wait';
    if (/양호|고려|긍정|유리/.test(s)) return 'good';
    return 'neutral';
  }

  function normalizeIpoAiEval(raw, it) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var badge = ipoStr(raw.badge || raw.opinion || raw.verdict || raw.summary);
    var pointsRaw = raw.points || raw.point || raw.lines || raw.checkpoints || [];
    if (typeof pointsRaw === 'string') pointsRaw = [pointsRaw];
    var points = [];
    if (Array.isArray(pointsRaw)) {
      for (var i = 0; i < pointsRaw.length && points.length < 3; i++) {
        var p = ipoStr(pointsRaw[i]);
        if (p) points.push(p);
      }
    }
    if (!badge && !points.length) return null;
    if (!badge) badge = (it && ipoStr(it.demandRatio)) ? '보통 · 신중 검토' : '수요예측 발표 전';
    var tone = ipoStr(raw.tone);
    if (tone !== 'good' && tone !== 'neutral' && tone !== 'wait') tone = ipoAiToneFromBadge(badge);
    if (!points.length) points = ['공시된 공모 정보만으로 정리한 참고 의견이에요. 청약 전 증권신고서를 꼭 확인해 주세요.'];
    return { badge: badge, tone: tone, points: points };
  }

  function ipoAiEvalBlockHtml(it) {
    var id = ipoItemKey(it);
    var st = ipoAiEvalState[id];
    var h = '<div class="ipo-ai-block">' +
      '<button type="button" class="ipo-ai-btn" data-ipo-ai="' + esc(id) + '">🤖 AI 평가</button>';
    if (st) {
      if (st.status === 'locked') {
        h += '<div class="ipo-ai-panel locked" data-ipo-ai-panel="' + esc(id) + '">' +
          '<div class="ipo-ai-locked-msg">' + esc(IPO_AI_KEY_MSG) + '</div>' +
          '<div class="ipo-ai-locked-sub">왼쪽 ☰ 메뉴 → 🐜 AI 도우미의 AI 설정에서 Gemini API 키를 등록하면 공모주 공개 정보로 AI 평가를 받아 볼 수 있어요.</div>' +
          '<button type="button" class="ipo-ai-key-btn" data-ipo-ai-key="1">🔑 API 키 설정하러 가기</button>' +
        '</div>';
      } else if (st.status === 'loading') {
        h += '<div class="ipo-ai-panel loading" data-ipo-ai-panel="' + esc(id) + '">🤖 AI가 공모주 공시 정보를 평가하는 중…</div>';
      } else if (st.status === 'error') {
        h += '<div class="ipo-ai-panel error" data-ipo-ai-panel="' + esc(id) + '">' +
          '<div class="ipo-ai-error-msg">' + esc(st.error || 'AI 평가를 받지 못했어요. 잠시 후 다시 시도해 주세요.') + '</div>' +
          '<button type="button" class="ipo-ai-retry-btn" data-ipo-ai-retry="' + esc(id) + '">↻ 다시 시도</button>' +
        '</div>';
      } else if (st.status === 'ready' && st.data) {
        var d = st.data;
        h += '<div class="ipo-ai-panel ready" data-ipo-ai-panel="' + esc(id) + '">' +
          '<div class="ipo-ai-head">' +
            '<span class="ipo-ai-badge ' + esc(d.tone) + '">🤖 ' + esc(d.badge) + '</span>' +
            '<span class="ipo-ai-src">AI 참고 의견 · 예측 아님</span>' +
          '</div>' +
          '<div class="ipo-ai-points">' +
            d.points.map(function (p, i) {
              return '<div class="ipo-ai-point"><span class="ipo-ai-point-no">' + (i + 1) + '.</span><span>' + esc(p) + '</span></div>';
            }).join('') +
          '</div>' +
          '<div class="ipo-ai-disclaimer">' + esc(IPO_AI_DISCLAIMER) + '</div>' +
        '</div>';
      }
    }
    h += '</div>';
    return h;
  }

  function loadIpoAiEval(it, force) {
    if (!it) return Promise.resolve(null);
    var key = getHelperApiKey();
    var id = ipoItemKey(it);
    if (!key) {
      ipoAiEvalState[id] = { status: 'locked' };
      renderIpoSchedule();
      return Promise.resolve(null);
    }
    var cur = ipoAiEvalState[id];
    if (!force && cur && (cur.status === 'loading' || cur.status === 'ready')) return Promise.resolve(cur.data || null);
    var seq = (ipoAiEvalSeq[id] || 0) + 1;
    ipoAiEvalSeq[id] = seq;
    ipoAiEvalState[id] = { status: 'loading' };
    renderIpoSchedule();
    return helperGeminiAsk(null, key, ipoAiPayloadForGemini(it)).then(function (text) {
      if (ipoAiEvalSeq[id] !== seq) return null;
      var parsed = parseIpoAiJson(text);
      var ev = normalizeIpoAiEval(parsed, it);
      if (!ev) {
        ipoAiEvalState[id] = { status: 'error', error: 'AI 평가 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요.' };
        renderIpoSchedule();
        return null;
      }
      ipoAiEvalState[id] = { status: 'ready', data: ev };
      renderIpoSchedule();
      return ev;
    }, function (err) {
      if (ipoAiEvalSeq[id] !== seq) return null;
      var detail = helperGeminiErrorSummary(err && err.helperBody) || (err && err.message ? String(err.message) : '');
      ipoAiEvalState[id] = { status: 'error', error: 'AI 평가를 받지 못했어요. 잠시 후 다시 시도해 주세요.' + (detail ? ' (' + detail + ')' : '') };
      renderIpoSchedule();
      return null;
    });
  }

  function ipoAiGoApiKey() {
    closeIpoSchedule();
    openHelper();
    toggleHelperKeyBox(true);
    setHelperKeyMsg('Gemini API 키를 입력하고 저장하면 AI 공모주 평가를 사용할 수 있어요.', '');
    var inp = document.getElementById('helperApiKeyInput');
    if (inp && inp.focus) { try { inp.focus(); } catch (e) {} }
    toast('🔑 AI 도우미의 API 키 입력 칸으로 이동했어요.');
    return true;
  }

  function onIpoScheduleBodyClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnIpoScheduleRetry')) { refreshIpoSchedule(); return; }
    if (t.closest('[data-ipo-ai-key]')) { ipoAiGoApiKey(); return; }
    var btn = t.closest('[data-ipo-ai]') || t.closest('[data-ipo-ai-retry]');
    if (!btn) return;
    var id = btn.getAttribute('data-ipo-ai') || btn.getAttribute('data-ipo-ai-retry');
    var it = findIpoItemByKey(id);
    if (it) loadIpoAiEval(it, true);
  }

  /* ---------------- 💬 v2.0.4 자유게시판 호스트 연결 (앱) ---------------- */
  /* Supabase REST 는 CORS(Origin: null 허용)를 응답하므로 WebView fetch 로 직접 호출한다.
   * 실패(네트워크 오류) 시 boardApi 가 rejected 되어 화면에 ↻ 다시 시도 안내가 나온다. */
  function boardHttpCall(method, path, headers, body) {
    var fetchFn = null;
    try { fetchFn = (typeof window.fetch === 'function') ? window.fetch : ((typeof fetch === 'function') ? fetch : null); } catch (e0) { fetchFn = null; }
    if (!fetchFn) return Promise.reject(new Error('fetch 를 사용할 수 없습니다'));
    var opts = { method: method, headers: headers };
    if (body !== null && typeof body !== 'undefined' && method !== 'GET' && method !== 'HEAD') opts.body = body;
    try { return Promise.resolve(fetchFn.call(window, BOARD_SUPABASE_URL + '/rest/v1/' + path, opts)); }
    catch (e) { return Promise.reject(e); }
  }
  function boardToast(msg) { try { toast(msg); } catch (e) {} }
  function boardShowModal(modal) { modal.classList.remove('hidden'); }
  function boardHideModal(modal) { modal.classList.add('hidden'); }
  function boardModalShown(modal) { return !modal.classList.contains('hidden'); }
  function boardCloseDrawerSafe() { try { closeDrawer(); } catch (e) {} }
  function boardOpenAntProfileSafe() {
    closeBoard();
    openAntProfile();
    var inp = document.getElementById('antNickInput');
    if (inp && inp.focus) { try { inp.focus(); } catch (e) {} }
  }

  /* ============================================================
   * 🔔 v2.1.3: 안 읽은 새 공지사항 개수 배지 (#drawerNoticeBadge)
   *  - 앱 시작 / 로그인 / 드로어 열기 때 board_posts 에서 category=eq.공지 (id 목록)만 가볍게 조회
   *  - localStorage `stockchart.notice_last_seen_id.v1` (숫자 id) 보다 큰 공지 글 개수를 숫자 배지로 표시 (0개면 숨김)
   *  - 📌 공지사항을 열면 최신 공지 id 를 lastSeenNoticeId 에 저장하고 배지를 즉시 숨김(0)
   * ============================================================ */
  function noticeLastSeenId() {
    var v = 0;
    try { v = Number(localStorage.getItem(NOTICE_LAST_SEEN_KEY)); } catch (e) { v = 0; }
    if (!isFinite(v) || v < 0) v = 0;
    return Math.floor(v);
  }
  function noticeSetLastSeenId(id) {
    var n = Number(id);
    if (!isFinite(n) || n <= 0) return noticeLastSeenId();
    n = Math.floor(n);
    var cur = noticeLastSeenId();
    if (n < cur) return cur;
    try { localStorage.setItem(NOTICE_LAST_SEEN_KEY, String(n)); } catch (e) {}
    noticeUnreadState.lastSeenId = n;
    return n;
  }
  function renderNoticeUnreadBadge(count) {
    var badge = document.getElementById('drawerNoticeBadge');
    var c = (typeof count === 'number' && isFinite(count)) ? Math.floor(count) : Math.floor(Number(noticeUnreadState.count) || 0);
    if (c < 0) c = 0;
    noticeUnreadState.count = c;
    if (!badge) return c;
    if (c > 0) {
      badge.textContent = String(c);
      if (badge.classList) badge.classList.remove('hidden');
      badge.hidden = false;
      if (badge.setAttribute) badge.setAttribute('aria-label', '안 읽은 새 공지 ' + c + '개');
    } else {
      badge.textContent = '';
      if (badge.classList) badge.classList.add('hidden');
      badge.hidden = true;
      if (badge.setAttribute) badge.setAttribute('aria-label', '안 읽은 새 공지 없음');
    }
    return c;
  }
  /* 조회 결과(공지 행 목록: { id, category } 또는 id 목록)에서 안 읽은 공지 개수 계산 */
  function noticeUnreadCountFromRows(rows) {
    var lastSeen = noticeLastSeenId();
    var n = 0, maxId = 0;
    if (Array.isArray(rows)) {
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (r == null) continue;
        if (typeof r === 'object') {
          if (r.category != null && String(r.category) !== BOARD_NOTICE_CAT) continue;   // 미리보기 프록시가 전체 글을 돌려줘도 공지만
          var id = Number(r.id);
          if (!isFinite(id) || id <= 0) continue;
          if (id > maxId) maxId = id;
          if (id > lastSeen) n += 1;
        } else {
          var nid = Number(r);
          if (!isFinite(nid) || nid <= 0) continue;
          if (nid > maxId) maxId = nid;
          if (nid > lastSeen) n += 1;
        }
      }
    }
    return { count: n, maxId: maxId, lastSeen: lastSeen };
  }
  function refreshNoticeUnreadCount(force) {
    /* 🔔 v2.1.3: 로그인한 계정이 있을 때만 조회 (로그인 화면에서는 배지를 숨김) */
    if (!authState.username) { renderNoticeUnreadBadge(0); return Promise.resolve(0); }
    if (noticeUnreadState.loading && !force && noticeUnreadState.promise) return noticeUnreadState.promise;
    noticeUnreadState.loading = true;
    var path = 'board_posts?select=id,category&category=eq.' + encodeURIComponent(BOARD_NOTICE_CAT) + '&order=id.asc&limit=200';
    noticeUnreadState.promise = boardApi('GET', path, null).then(function (rows) {
      noticeUnreadState.loading = false;
      noticeUnreadState.promise = null;
      var info = noticeUnreadCountFromRows(Array.isArray(rows) ? rows : []);
      noticeUnreadState.maxId = Math.max(Number(noticeUnreadState.maxId) || 0, info.maxId);
      noticeUnreadState.lastSeenId = noticeLastSeenId();
      noticeUnreadState.loadedAt = Date.now();
      if (boardState.open && boardIsNoticeMode()) {
        noticeSetLastSeenId(info.maxId);
        renderNoticeUnreadBadge(0);   // 공지사항을 보고 있는 동안에는 읽음 처리
      } else {
        renderNoticeUnreadBadge(info.count);
      }
      return info.count;
    }, function () {
      noticeUnreadState.loading = false;
      noticeUnreadState.promise = null;
      renderNoticeUnreadBadge(noticeUnreadState.count);   // 실패 시 기존 배지 유지
      return noticeUnreadState.count;
    });
    return noticeUnreadState.promise;
  }
  function markNoticesSeen() {
    /* 📌 v2.1.3: 📌 공지사항을 열면 최신 공지 id 를 lastSeenNoticeId 에 저장하고 배지를 즉시 숨김(0) */
    var maxId = 0;
    for (var i = 0; i < boardState.posts.length; i++) {
      var p = boardState.posts[i];
      if (p && boardIsNotice(p)) {
        var id = Number(p.id);
        if (isFinite(id) && id > maxId) maxId = id;
      }
    }
    if ((Number(noticeUnreadState.maxId) || 0) > maxId) maxId = Number(noticeUnreadState.maxId) || 0;
    if (maxId > 0) noticeSetLastSeenId(maxId);
    noticeUnreadState.lastSeenId = noticeLastSeenId();
    renderNoticeUnreadBadge(0);
    return noticeUnreadState.lastSeenId;
  }

  /* ============================================================
   * 💬 v2.0.4: 자유게시판 (Supabase board_posts · board_comments) + 내 개미 닉네임
   *  - 왼쪽 ☰ 드로어 `자유게시판` → #boardModal
   *  - 말머리: 전체 · 자유 · 국장 · 미장 · 수익인증
   *  - 작성자: 내 개미 정보 닉네임 + 현재 등급 (`닉네임|Lv.N`)
   *  - 삭제 비밀번호 4자리는 SHA-256 해시(pin_hash)로만 저장 (평문 저장·기록 없음)
   *  - 사칭 금지어(닉네임) · 비속어(닉네임·제목·본문·댓글) 필터 + 관리자 인증 예외
   * ============================================================ */
  var BOARD_SUPABASE_URL = 'https://blrjldkrzrazptqsfzpc.supabase.co';
  var BOARD_API_KEY = 'sb_publishable_MMRO4xqdhaxyui987Cq-cw_8Frm5x4O';
  var BOARD_ADMIN_HASH = '2df14b5dea8068afca014e500e854af7724ee9c271779b16b00eb262b3fb1743';
  var BOARD_CATS = ['자유', '국장', '미장', '수익인증'];
  /* 📌 v2.1.3: 공지사항은 `📌 공지사항` 전용 화면(#noticeBoardModal)에서만 — 자유게시판 글쓰기 말머리에는 공지 없음 */
  var BOARD_NOTICE_CATS = ['공지'];
  /* 📌 v2.1.3: 자유게시판 말머리 필터 탭 — 전체 · 자유 · 국장 · 미장 · 수익인증 (📌 공지 탭 제거) */
  var BOARD_TABS = ['전체', '자유', '국장', '미장', '수익인증'];
  var BOARD_NOTICE_CAT = '공지';
  /* 🔔 v2.1.3: 안 읽은 새 공지사항 개수 배지 — 마지막으로 열어 본 공지 id (localStorage) */
  var NOTICE_LAST_SEEN_KEY = 'stockchart.notice_last_seen_id.v1';
  /* 📊 v2.0.6: 수익인증 글 첨부 카드 마커 (board_posts.content 맨 앞에 저장 · 추가 컬럼 없음) */
  var BOARD_PROFIT_PREFIX = '[[PROFIT_CARD:';
  var BOARD_PROFIT_MARKER_END = ']]';
  /* 📷 v2.0.9: 사진 첨부 마커 (board_posts.content 안에 [[IMG:data:image/jpeg;base64,...]] 로 저장 · 추가 컬럼/스토리지 없음) */
  var BOARD_IMG_PREFIX = '[[IMG:';
  var BOARD_IMG_MARKER_END = ']]';
  var BOARD_IMG_MAX_DIM = 800;
  var BOARD_IMG_JPEG_QUALITY = 0.72;
  var BOARD_IMG_MAX_INPUT_BYTES = 12 * 1024 * 1024;
  var BOARD_IMG_MAX_DATAURL = 700000;
  /* data:image/ URL만 허용 (SVG·javascript: 등 XSS 차단) */
  var BOARD_IMG_DATA_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
  var BOARD_IMG_ERR_TYPE = '이미지 파일만 첨부할 수 있어요. (JPG · PNG · WEBP · GIF)';
  var BOARD_IMG_ERR_SIZE = '사진이 너무 커요. 12MB 이하 사진을 골라 주세요.';
  var BOARD_IMG_ERR_FAIL = '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.';
  var BOARD_IMG_ERR_BIG = '사진을 압축했는데도 너무 커요. 다른 사진을 골라 주세요.';
  /* 📌 v2.0.9: 공지글 좋아요·댓글 제한 · 공지글 삭제 관리자 전용 */
  var BOARD_NOTICE_LOCK_MSG = '📌 공지글에는 좋아요와 댓글을 작성할 수 없어요.';
  var BOARD_NOTICE_DELETE_LOCK_MSG = '📌 공지글은 관리자만 삭제할 수 있어요.'; 
  var BOARD_NOTICE_EDIT_LOCK_MSG = '📌 공지글은 관리자만 수정할 수 있어요.';   // 📌 v2.1.1: 공지글 관리자 전용 수정
  var BOARD_NOTICE_WRITE_LOCK_MSG = '📌 공지사항 작성은 관리자만 할 수 있어요.';   // 📌 v2.1.3: 공지사항 작성 관리자 전용 · 함수 레벨 차단
  var BOARD_NICK_KEY = 'stockchart.ant_nickname.v1';
  /* 🎖️ v2.0.9: 내 개미 대표 칭호 — 달성한 업적 배지 1개를 골라 장착 (app_data.antTitle) */
  var BOARD_TITLE_KEY = 'stockchart.ant_title.v1';
  var BOARD_LIKED_KEY = 'stockchart.board_liked.v1';
  var BOARD_ADMIN_FLAG_KEY = 'stockchart.board_admin.v1';
  var BOARD_GLYPH_PATTERN = /[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g;
  /* 사칭 금지어 — 관리자 인증(관리자 비밀번호) 없이는 닉네임에 사용할 수 없다 */
  var BOARD_IMPERSONATION_WORDS = [
    'gm', '운영자', '운영진', '관리자', '어드민', 'admin', 'administrator',
    'staff', '스태프', '매니저', '시스템', 'system', '공식', 'official'
  ];
  /* 비속어·욕설 — 관리자 여부와 무관하게 닉네임·제목·본문·댓글에서 막는다 */
  var BOARD_PROFANITY_WORDS = [
    '시발', '씨발', '씨팔', '시팔', '씹', 'ㅅㅂ', 'ㅆㅂ', '씨부랄', '시부랄', '부랄',
    '병신', 'ㅂㅅ', '개새끼', '개세끼', '새끼', '세끼', '존나', '존니', 'ㅈㄴ', '좆', '좃',
    '미친놈', '미친년', '지랄', 'ㅈㄹ', '닥쳐', '꺼져', '엿먹', '썅', '후레자식', '호로',
    '걸레', '창녀', '갈보', '개년', '개놈', '염병', '잡놈', '똥개', '멍청이', '등신', 'ㅄ',
    'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'dick', 'slut', 'whore', 'cunt',
    'faggot', 'nigger', 'motherfucker', 'sex'
  ];
  var BOARD_IMPERSONATION_MSG = '운영자·관리자·GM 등 사칭 우려가 있는 단어는 닉네임에 사용할 수 없어요.';
  var BOARD_PROFANITY_MSG = '부적절한 표현(비속어)이 포함되어 있어 등록할 수 없어요.';

  var boardState = {
    open: false, mode: 'board', view: 'list', cat: '전체', status: 'idle', error: '',
    posts: [], commentsByPost: {}, detailId: null,
    writeCat: '자유', writeError: '', writeBusy: false, commentBusy: false,
    pinPrompt: null, likeBusy: false, loadedAt: 0,
    profitAttach: null, profitItems: [],  // 📊 v2.0.6: 수익인증 글 첨부 선택 { key, name, code, market, kind, pct, pnlText }
    photoData: null, photoBusy: false, photoError: '', photoViewerOpen: false,   // 📷 v2.0.9: 첨부 사진(data URL) · 압축 중 · 오류 · 크게 보기
    editingPostId: null   // 📌 v2.1.1: 공지글 관리자 전용 수정 모드(수정 중인 글 id)
  };
  var boardLoadPromise = null;
  /* 🔔 v2.1.3: 안 읽은 새 공지사항 개수 배지 상태 */
  var noticeUnreadState = { count: 0, maxId: 0, lastSeenId: 0, loading: false, promise: null, loadedAt: 0 };
  var antNickname = '';
  var antTitle = '';   // 🎖️ v2.0.9: 장착 중인 대표 칭호 (예: '💎 다이아 손')
  /* 🏆 v2.0.6: 수익률 랭킹 모달 상태 · 🐜 v2.0.6: 다른 개미 프로필 모달 상태 */
  var rankState = { open: false, loading: false, error: '', entries: [], loadedAt: 0, promise: null };
  var antUserProfileState = { open: false, loading: false, error: '', nick: '', levelText: '', profile: null };

  function boardTrimNick(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''); }
  function boardNormText(v) { return String(v == null ? '' : v).toLowerCase().replace(BOARD_GLYPH_PATTERN, ''); }
  function boardContainsAnyWord(text, words) {
    var norm = boardNormText(text);
    if (!norm) return false;
    for (var i = 0; i < words.length; i++) {
      var w = boardNormText(words[i]);
      if (w && norm.indexOf(w) >= 0) return true;
    }
    return false;
  }
  function boardContainsImpersonation(text) { return boardContainsAnyWord(text, BOARD_IMPERSONATION_WORDS); }
  function boardContainsProfanity(text) { return boardContainsAnyWord(text, BOARD_PROFANITY_WORDS); }

  function loadAntNickname() {
    try { antNickname = boardTrimNick(localStorage.getItem(BOARD_NICK_KEY) || ''); } catch (e) { antNickname = ''; }
    return antNickname;
  }
  function getAntNickname() { return boardTrimNick(antNickname); }
  /* 🎖️ v2.0.9: 대표 칭호 — ANT_BADGES 의 `이모지 이름` 문자열 하나만 허용 */
  function antBadgeTitleText(b) { return b ? (String(b.emoji || '') + ' ' + String(b.name || '')).trim() : ''; }
  function antTitleIsValid(t) {
    var s = String(t == null ? '' : t).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (!s || s.length > 30 || s.indexOf('|') >= 0) return false;
    for (var i = 0; i < ANT_BADGES.length; i++) if (antBadgeTitleText(ANT_BADGES[i]) === s) return true;
    return false;
  }
  function loadAntTitle() {
    var t = '';
    try { t = String(localStorage.getItem(BOARD_TITLE_KEY) || '').trim(); } catch (e) { t = ''; }
    antTitle = antTitleIsValid(t) ? t.replace(/\s+/g, ' ').trim() : '';
    return antTitle;
  }
  function getAntTitle() { return antTitleIsValid(antTitle) ? antTitle : ''; }
  function setAntTitle(raw) {
    var s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    antTitle = antTitleIsValid(s) ? s : '';
    try {
      if (antTitle) localStorage.setItem(BOARD_TITLE_KEY, antTitle);
      else localStorage.removeItem(BOARD_TITLE_KEY);
    } catch (e) {}
    return antTitle;
  }
  /* 달성한 배지만 대표 칭호로 장착/해제 토글 */
  function toggleAntTitle(badgeId) {
    var id = String(badgeId == null ? '' : badgeId);
    var prof = computeAntProfile();
    var found = null;
    for (var i = 0; i < prof.badges.length; i++) if (prof.badges[i].id === id) { found = prof.badges[i]; break; }
    if (!found || !found.achieved) {
      try { boardToast('달성한 배지만 대표 칭호로 장착할 수 있어요.'); } catch (e) {}
      return null;
    }
    var text = antBadgeTitleText(found);
    var next = (getAntTitle() === text) ? '' : text;
    setAntTitle(next);
    scheduleCloudSave();   // 🔐 app_data.antTitle 자동 저장
    renderAntProfileUI();
    try { boardToast(next ? ('🎖️ 대표 칭호 장착: [' + next + ']') : '대표 칭호를 해제했어요.'); } catch (e) {}
    if (boardState.open) renderBoard();
    return next;
  }
  function isBoardAdminAuthorized() {
    if (authIsAdminSession()) return true;   // 🔐 v2.0.5: 관리자 계정(admin3240 · app_data.isAdmin)으로 로그인하면 관리자 권한
    try { return localStorage.getItem(BOARD_ADMIN_FLAG_KEY) === '1'; } catch (e) { return false; }
  }
  function setBoardAdminAuthorized(on) {
    try {
      if (on) localStorage.setItem(BOARD_ADMIN_FLAG_KEY, '1');
      else localStorage.removeItem(BOARD_ADMIN_FLAG_KEY);
    } catch (e) {}
  }
  function boardAdminHash() {
    try {
      if (typeof window !== 'undefined' && window.__BOARD_ADMIN_HASH_OVERRIDE__) return String(window.__BOARD_ADMIN_HASH_OVERRIDE__);
    } catch (e) {}
    return BOARD_ADMIN_HASH;
  }
  function boardAdminPinMatches(pin, hash) {
    var h = String(hash == null ? '' : hash).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(h)) return false;
    return sha256Hex(pin) === h;
  }
  function boardIsAdminPin(pin) {
    return boardAdminPinMatches(pin, boardAdminHash());
  }

  /* 닉네임 저장: { ok, error, code, nickname } */
  function saveAntNickname(raw, adminPin) {
    var v = boardTrimNick(raw);
    if (boardContainsProfanity(v)) return { ok: false, code: 'profanity', error: BOARD_PROFANITY_MSG };
    if (boardContainsImpersonation(v)) {
      var pin = String(adminPin == null ? '' : adminPin).replace(/\s+/g, '');
      var adminSession = authIsAdminSession();   // 🔐 v2.0.5: 관리자 계정으로 로그인했으면 관리자 비밀번호 입력 없이 허용
      if (!adminSession && (!pin || !boardIsAdminPin(pin))) return { ok: false, code: 'impersonation', error: BOARD_IMPERSONATION_MSG };
      if (!adminSession) setBoardAdminAuthorized(true);
    }
    if (v.length < 2 || v.length > 12) return { ok: false, code: 'length', error: '닉네임은 2~12자로 입력해 주세요.' };
    if (v.indexOf('|') >= 0) return { ok: false, code: 'char', error: '닉네임에는 | 문자를 넣을 수 없어요.' };
    antNickname = v;
    try { localStorage.setItem(BOARD_NICK_KEY, v); } catch (e) {}
    scheduleCloudSave();   // 🔐 v2.0.5: 닉네임 변경 → 클라우드 자동 저장
    return { ok: true, nickname: v, admin: isBoardAdminAuthorized() };
  }

  function boardAuthorValue() {
    var nick = getAntNickname();
    if (!nick) return '';
    var p = computeAntProfile();
    var lv = (p && p.levelText ? p.levelText : 'Lv.1');
    var title = getAntTitle();
    return title ? (nick + '|' + lv + '|' + title) : (nick + '|' + lv);
  }
  /* 🎖️ v2.0.9: `닉네임` · `닉네임|Lv.N`(기존 2단) · `닉네임|Lv.N|칭호`(3단) 모두 안전 파싱 */
  function boardParseAuthor(raw) {
    var s = String(raw == null ? '' : raw).trim();
    var parts = s.split('|');
    if (parts.length >= 2 && /^Lv\.\d+$/.test(String(parts[1]).trim())) {
      return {
        nick: String(parts[0]).trim(),
        level: String(parts[1]).trim(),
        title: parts.length >= 3 ? parts.slice(2).join('|').trim() : ''
      };
    }
    var idx = s.lastIndexOf('|');
    if (idx > 0) {
      var rv = s.slice(idx + 1).trim();
      if (/^Lv\.\d+$/.test(rv)) return { nick: s.slice(0, idx).trim(), level: rv, title: '' };
    }
    return { nick: s, level: '', title: '' };
  }
  function boardTitleBadgeHtml(title) {
    var t = String(title == null ? '' : title).trim();
    if (!t) return '';
    if (t.length > 30) t = t.slice(0, 30);
    return '<span class="ant-title-badge board-title-badge">[' + esc(t) + ']</span>';
  }
  function boardAuthorBadgeHtml(nick) {
    return boardContainsImpersonation(nick) ? '<span class="board-admin-badge">👑 관리자</span>' : '';
  }

  /* ---------- SHA-256 (순수 JS · WebView file:// 에서도 동작) ---------- */
  function sha256Hex(input) {
    function utf8Bytes(str) {
      var bytes = [];
      var s = String(str == null ? '' : str);
      for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c < 0x80) bytes.push(c);
        else if (c < 0x800) { bytes.push(0xC0 | (c >> 6), 0x80 | (c & 63)); }
        else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
          var c2 = s.charCodeAt(++i);
          var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
          bytes.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        } else { bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
      }
      return bytes;
    }
    var bytes = utf8Bytes(input);
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 0x100000000);
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
    bytes.push((bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255);
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    var w = new Array(64);
    for (var off = 0; off < bytes.length; off += 64) {
      for (var i = 0; i < 16; i++) {
        w[i] = ((bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3]) >>> 0;
      }
      for (var i2 = 16; i2 < 64; i2++) {
        var s0 = rotr(w[i2 - 15], 7) ^ rotr(w[i2 - 15], 18) ^ (w[i2 - 15] >>> 3);
        var s1 = rotr(w[i2 - 2], 17) ^ rotr(w[i2 - 2], 19) ^ (w[i2 - 2] >>> 10);
        w[i2] = (w[i2 - 16] + s0 + w[i2 - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var j = 0; j < 64; j++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var t1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = '';
    for (var k = 0; k < 8; k++) out += ('00000000' + H[k].toString(16)).slice(-8);
    return out;
  }

  /* ---------- 날짜 표시 ---------- */
  function boardPad2(n) { return (n < 10 ? '0' : '') + n; }
  function boardTimeText(iso) {
    var t = Date.parse(String(iso || ''));
    if (!isFinite(t)) return '';
    var diff = Math.max(0, Date.now() - t);
    var min = Math.floor(diff / 60000);
    if (min < 1) return '방금 전';
    if (min < 60) return min + '분 전';
    var hr = Math.floor(min / 60);
    if (hr < 24) return hr + '시간 전';
    var day = Math.floor(hr / 24);
    if (day < 7) return day + '일 전';
    var d = new Date(t);
    return d.getFullYear() + '.' + boardPad2(d.getMonth() + 1) + '.' + boardPad2(d.getDate());
  }
  function boardDateTimeText(iso) {
    var t = Date.parse(String(iso || ''));
    if (!isFinite(t)) return '';
    var d = new Date(t);
    return d.getFullYear() + '.' + boardPad2(d.getMonth() + 1) + '.' + boardPad2(d.getDate()) + ' ' + boardPad2(d.getHours()) + ':' + boardPad2(d.getMinutes());
  }
  function boardCatKey(cat) {
    var c = String(cat || '');
    if (c === '공지') return 'notice';
    if (c === '국장') return 'kr';
    if (c === '미장') return 'us';
    if (c === '수익인증') return 'profit';
    return 'free';
  }
  function boardIsNotice(post) { return String((post && post.category) || '') === BOARD_NOTICE_CAT; }
  function boardCatLabel(cat) { return String(cat || '') === BOARD_NOTICE_CAT ? '📌 공지' : String(cat || ''); }
  /* 📌 v2.1.3: 공지사항 전용 모드(#noticeBoardModal) · 자유게시판 모드(#boardModal) 구분 */
  function boardIsNoticeMode() { return boardState.mode === 'notice'; }
  function boardListName() { return boardIsNoticeMode() ? '공지사항' : '자유게시판'; }
  /* 📌 v2.1.3: 현재 모드의 모달 안 요소를 찾는다 (공지사항 모드에서는 notice* 요소로 연결) */
  function boardEl(id) {
    if (boardIsNoticeMode()) {
      if (id === 'boardModal') return document.getElementById('noticeBoardModal');
      if (id === 'boardTabs') return document.getElementById('noticeTabs');
      if (id === 'boardBody') return document.getElementById('noticeBody');
      if (id === 'btnBoardWrite') return document.getElementById('btnNoticeWrite');
      if (id === 'btnBoardClose') return document.getElementById('btnNoticeClose');
    }
    return document.getElementById(id);
  }
  function boardActiveModalEl() {
    return document.getElementById(boardIsNoticeMode() ? 'noticeBoardModal' : 'boardModal');
  }
  /* 📌 v2.1.3: 자유게시판 글쓰기 말머리는 항상 자유·국장·미장·수익인증(공지 없음).
   * 공지사항 화면 글쓰기는 관리자만 + `공지` 말머리 고정 */
  function boardWriteCats() {
    if (boardIsNoticeMode()) return BOARD_NOTICE_CATS.slice();
    return BOARD_CATS.slice();
  }
  /* 📌 v2.1.3 (steering): noticeCat(공지) 글 작성은 관리자 계정(authIsAdminSession)만 허용 — 함수 레벨 방어 */
  function boardCanWriteNoticeCategory(cat) {
    if (String(cat || '') !== BOARD_NOTICE_CAT) return true;
    return !!authIsAdminSession();
  }
  /* 📌 v2.0.6: 공지 글은 항상 최상단 · 그 아래 일반 글은 최신순(같으면 id 큰 순) */
  function boardSortPosts(list) {
    return list.slice().sort(function (a, b) {
      var na = boardIsNotice(a) ? 0 : 1, nb = boardIsNotice(b) ? 0 : 1;
      if (na !== nb) return na - nb;
      var ta = Date.parse(String((a && a.created_at) || '')) || 0;
      var tb = Date.parse(String((b && b.created_at) || '')) || 0;
      if (ta !== tb) return tb - ta;
      return (Number(b && b.id) || 0) - (Number(a && a.id) || 0);
    });
  }

  /* ============================================================
   * 📊 v2.0.6: 수익인증 카드 (토스증권 스타일 미니 카드)
   *  - board_posts.content 맨 앞 [[PROFIT_CARD:{...}]]\n + 본문 텍스트
   *  - 목록 카드 · 상세 화면에서 마커를 파싱해 카드로 렌더링 (텍스트는 esc)
   * ============================================================ */
  function boardSignedWon(v) {
    var r = Math.round(Number(v) || 0);
    if (!isFinite(r)) r = 0;
    return fmtSigned(r) + '원';
  }
  /* 내 모의투자 보유 종목 + 최근 매도 실현손익 목록 (글쓰기 첨부 후보) */
  function boardProfitItems() {
    var items = [];
    var fxRate = Number(fxCache.rate) || 0;
    for (var i = 0; i < paper.holdings.length; i++) {
      var h = paper.holdings[i];
      if (!h || !h.code) continue;
      var avg = Number(h.avg);
      var qty = Number(h.qty);
      if (!(avg > 0) || !(qty > 0)) continue;
      var q = paperQuoteFor(h.code);
      var price = (q && q.price != null) ? Number(q.price) : avg;
      if (!isFinite(price)) price = avg;
      var krwRate = (h.ccy === 'USD') ? fxRate : 1;
      var pct = (price - avg) / avg * 100;
      var pnlKrw = (price - avg) * qty * krwRate;
      items.push({
        key: 'hold:' + String(h.code).toUpperCase(),
        kind: '보유', name: String(h.name || h.code), code: String(h.code).toUpperCase(),
        market: (h.ccy === 'USD' ? 'US' : 'KR'), pct: pct, pnl: pnlKrw, pnlText: boardSignedWon(pnlKrw)
      });
    }
    items.sort(function (a, b) { return (b.pct - a.pct) || String(a.code).localeCompare(String(b.code)); });
    var sells = [];
    for (var j = paperHistory.length - 1; j >= 0 && sells.length < 10; j--) {
      var r = paperHistory[j];
      if (!r || r.side !== 'sell') continue;
      var pnl = paperRecordRealizedPnl(r);
      if (pnl == null) continue;
      var roi = (r.roiPct != null && isFinite(Number(r.roiPct))) ? Number(r.roiPct) : null;
      if (roi == null) {
        var base = (Number(r.avgBuyKrw) || 0) * (Number(r.qty) || 0);
        roi = base > 0 ? pnl / base * 100 : 0;
      }
      sells.push({
        key: 'real:' + j + ':' + String(r.code || '').toUpperCase(),
        kind: '실현', name: String(r.name || r.code || ''), code: String(r.code || '').toUpperCase(),
        market: (r.market === 'us' ? 'US' : 'KR'), pct: roi, pnl: pnl, pnlText: boardSignedWon(pnl)
      });
    }
    return items.concat(sells);
  }
  function boardProfitMarker(card) {
    var obj = {
      name: String((card && card.name) || ''), code: String((card && card.code) || ''),
      market: (card && card.market === 'US') ? 'US' : 'KR',
      kind: (card && card.kind === '실현') ? '실현' : '보유',
      pct: Math.round((Number(card && card.pct) || 0) * 100) / 100,
      pnlText: String((card && card.pnlText) || '')
    };
    return BOARD_PROFIT_PREFIX + JSON.stringify(obj) + BOARD_PROFIT_MARKER_END;
  }
  function boardParseProfitCard(raw) {
    var s = String(raw == null ? '' : raw);
    if (s.indexOf(BOARD_PROFIT_PREFIX) !== 0) return { card: null, text: s };
    var end = s.indexOf(BOARD_PROFIT_MARKER_END, BOARD_PROFIT_PREFIX.length);
    if (end < 0) return { card: null, text: s };
    var json = s.slice(BOARD_PROFIT_PREFIX.length, end);
    var obj = null;
    try { obj = JSON.parse(json); } catch (e) { obj = null; }
    if (!obj || typeof obj !== 'object' || !obj.name) return { card: null, text: s };
    var pct = Number(obj.pct);
    if (!isFinite(pct)) pct = 0;
    var card = {
      name: String(obj.name || ''), code: String(obj.code || ''),
      market: obj.market === 'US' ? 'US' : 'KR',
      kind: obj.kind === '실현' ? '실현' : '보유',
      pct: pct, pnlText: String(obj.pnlText || '')
    };
    var rest = s.slice(end + BOARD_PROFIT_MARKER_END.length);
    rest = rest.replace(/^\r?\n/, '');
    return { card: card, text: rest };
  }
  function boardProfitCardHtml(card, opts) {
    if (!card) return '';
    var pct = Number(card.pct) || 0;
    var dir = pct > 0 ? 'up' : (pct < 0 ? 'down' : 'flat');
    var kindCls = card.kind === '실현' ? 'real' : 'hold';
    var pctText = (pct > 0 ? '+' : '') + pct.toFixed(2) + '%';
    /* 🔗 v2.1.9: 수익인증 카드를 누르면 해당 종목 상세로 이동 (글쓰기 첨부 미리보기에서는 제외) */
    var linkAttrs = (opts && opts.noLink) ? '' : stockLinkAttrs(card.code, card.name, card.market);
    var linkHost = linkAttrs ? ' stock-link-host' : '';
    return '<div class="board-profit-card ' + dir + linkHost + '" data-profit-card="1"' + linkAttrs + '>' +
      '<div class="bpc-top"><span class="bpc-name">' + esc(card.name) + '</span>' +
        '<span class="bpc-kind ' + kindCls + '">' + esc(card.kind) + '</span></div>' +
      '<div class="bpc-mid"><span class="bpc-pct">' + esc(pctText) + '</span>' +
        '<span class="bpc-pnl">' + esc(card.pnlText) + '</span></div>' +
      '<div class="bpc-code">' + esc((card.market === 'US' ? '🇺🇸 ' : '🇰🇷 ') + card.code) + '</div>' +
    '</div>';
  }
  function boardProfitAttachHtml() {
    var items = boardProfitItems();
    boardState.profitItems = items;
    var att = boardState.profitAttach;
    if (att) {
      var found = null;
      for (var f = 0; f < items.length; f++) if (items[f].key === att.key) { found = items[f]; break; }
      if (!found) { boardState.profitAttach = null; att = null; }
      else att = found;
    }
    var listHtml;
    if (!items.length) {
      listHtml = '<div class="bpa-empty" id="boardProfitEmpty">아직 모의투자 보유·매도 내역이 없어요.</div>';
    } else {
      listHtml = items.map(function (it) {
        var dir = it.pct > 0 ? 'up' : (it.pct < 0 ? 'down' : 'flat');
        var sel = att && att.key === it.key;
        return '<button type="button" class="bpa-item' + (sel ? ' sel' : '') + '" data-board-profit="' + esc(it.key) + '">' +
          '<span class="bpa-item-main"><span class="bpa-item-name">' + esc(it.name) + '</span>' +
            '<span class="bpa-item-kind">' + esc(it.kind) + ' · ' + (it.market === 'US' ? '미국' : '국내') + '</span></span>' +
          '<span class="bpa-item-val ' + dir + '">' + esc((it.pct > 0 ? '+' : '') + it.pct.toFixed(2) + '%') +
            '<span class="bpa-item-pnl">' + esc(it.pnlText) + '</span></span>' +
        '</button>';
      }).join('');
    }
    var prevHtml = att ? (
      '<div class="bpa-preview-wrap" id="boardProfitPreview">' +
        '<div class="bpa-selected-label">첨부 미리보기</div>' +
        boardProfitCardHtml(att, { noLink: true }) +
        '<button type="button" class="bpa-clear" id="btnBoardProfitClear">✕ 첨부 해제</button>' +
      '</div>'
    ) : '';
    return '<div class="board-profit-attach" id="boardProfitAttach">' +
      '<div class="bpa-title">📊 내 수익 종목 첨부 (선택)</div>' +
      '<div class="bpa-sub">하나를 고르면 글에 수익인증 카드가 붙어요. 다시 누르면 해제돼요.</div>' +
      '<div class="bpa-list" id="boardProfitList">' + listHtml + '</div>' + prevHtml +
    '</div>';
  }
  function renderBoardProfitAttach() {
    var wrap = document.getElementById('boardProfitAttachWrap');
    if (!wrap) return false;
    wrap.innerHTML = (boardState.writeCat === '수익인증') ? boardProfitAttachHtml() : '';
    return true;
  }
  function toggleBoardProfitAttach(key) {
    var items = boardState.profitItems && boardState.profitItems.length ? boardState.profitItems : boardProfitItems();
    var found = null;
    for (var i = 0; i < items.length; i++) if (items[i].key === key) { found = items[i]; break; }
    if (!found) return null;
    if (boardState.profitAttach && boardState.profitAttach.key === found.key) boardState.profitAttach = null;
    else boardState.profitAttach = found;
    renderBoardProfitAttach();
    return boardState.profitAttach;
  }

  /* ============================================================
   * 📷 v2.0.9: 자유게시판 사진 첨부 (1장 · canvas 800px JPEG 0.72 압축)
   *  - content 안에 [[IMG:data:image/jpeg;base64,...]] 마커로 저장 (추가 컬럼 없음)
   *  - data:image/ URL 만 허용 · 모든 값 esc() 로 XSS 차단
   * ============================================================ */
  function boardSafeImageDataUrl(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || s.length > BOARD_IMG_MAX_DATAURL) return '';
    if (s.indexOf('data:image/') !== 0) return '';
    if (!BOARD_IMG_DATA_RE.test(s)) return '';
    return s;
  }
  function boardImageMarker(dataUrl) {
    var safe = boardSafeImageDataUrl(dataUrl);
    return safe ? (BOARD_IMG_PREFIX + safe + BOARD_IMG_MARKER_END) : '';
  }
  function boardParseImageMarker(raw) {
    var s = String(raw == null ? '' : raw);
    if (s.indexOf(BOARD_IMG_PREFIX) !== 0) return { matched: false, image: '', text: s };
    var end = s.indexOf(BOARD_IMG_MARKER_END, BOARD_IMG_PREFIX.length);
    if (end < 0) return { matched: false, image: '', text: s };
    var dataUrl = s.slice(BOARD_IMG_PREFIX.length, end);
    var rest = s.slice(end + BOARD_IMG_MARKER_END.length).replace(/^\r?\n/, '');
    return { matched: true, image: boardSafeImageDataUrl(dataUrl), text: rest };
  }
  /* content 맨 앞에 붙은 [[PROFIT_CARD:...]] · [[IMG:...]] 마커를 순서와 무관하게 모두 분리 */
  function boardParseContent(raw) {
    var s = String(raw == null ? '' : raw);
    var card = null, image = '';
    for (var guard = 0; guard < 4; guard++) {
      if (s.indexOf(BOARD_PROFIT_PREFIX) === 0) {
        var p = boardParseProfitCard(s);
        if (!p.card) break;
        card = p.card; s = p.text; continue;
      }
      if (s.indexOf(BOARD_IMG_PREFIX) === 0) {
        var q = boardParseImageMarker(s);
        if (!q.matched) break;
        if (q.image && !image) image = q.image;
        s = q.text; continue;
      }
      break;
    }
    return { card: card, image: image, text: s };
  }
  function boardImageTargetSize(w, h) {
    var W = Number(w) || 0, H = Number(h) || 0;
    if (!(W > 0) || !(H > 0)) return { w: 0, h: 0 };
    var scale = Math.min(1, BOARD_IMG_MAX_DIM / W, BOARD_IMG_MAX_DIM / H);
    return { w: Math.max(1, Math.round(W * scale)), h: Math.max(1, Math.round(H * scale)) };
  }
  function boardCompressImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (typeof FileReader === 'undefined') { reject(new Error(BOARD_IMG_ERR_FAIL)); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error(BOARD_IMG_ERR_FAIL)); };
      reader.onload = function () {
        var src = String(reader.result || '');
        if (!src) { reject(new Error(BOARD_IMG_ERR_FAIL)); return; }
        var img = new Image();
        img.onerror = function () { reject(new Error(BOARD_IMG_ERR_FAIL)); };
        img.onload = function () {
          try {
            var w = Number(img.naturalWidth || img.width) || 0;
            var h = Number(img.naturalHeight || img.height) || 0;
            if (!(w > 0) || !(h > 0)) { reject(new Error(BOARD_IMG_ERR_FAIL)); return; }
            var t = boardImageTargetSize(w, h);
            var canvas = document.createElement('canvas');
            canvas.width = t.w; canvas.height = t.h;
            var ctx = (canvas.getContext && canvas.getContext('2d')) || null;
            if (!ctx) { reject(new Error(BOARD_IMG_ERR_FAIL)); return; }
            ctx.drawImage(img, 0, 0, t.w, t.h);
            var dataUrl = canvas.toDataURL('image/jpeg', BOARD_IMG_JPEG_QUALITY);
            var safe = boardSafeImageDataUrl(dataUrl);
            if (!safe) { reject(new Error(BOARD_IMG_ERR_BIG)); return; }
            resolve(safe);
          } catch (e) { reject(new Error(BOARD_IMG_ERR_FAIL)); }
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });
  }
  function boardPhotoAttachHtml() {
    var photo = boardSafeImageDataUrl(boardState.photoData || '');
    var busy = !!boardState.photoBusy;
    var msg = '<div class="board-msg' + (boardState.photoError ? ' err' : '') + '" id="boardPhotoMsg">' + esc(boardState.photoError || '') + '</div>';
    if (photo) {
      return '<div class="board-photo-attach" id="boardPhotoAttach">' +
        '<div class="board-photo-preview" id="boardPhotoPreview">' +
          '<img class="board-photo-thumb" id="boardPhotoPreviewImg" src="' + esc(photo) + '" alt="첨부 사진 미리보기">' +
          '<div class="board-photo-actions">' +
            '<input type="file" id="boardPhotoInput" class="board-photo-input" accept="image/*" hidden>' +
            '<button type="button" class="board-photo-btn" id="btnBoardPhotoPick"' + (busy ? ' disabled' : '') + '>' + (busy ? '압축 중…' : '📷 사진 교체') + '</button>' +
            '<button type="button" class="board-photo-clear" id="btnBoardPhotoClear">✕ 사진 제거</button>' +
          '</div>' +
        '</div>' + msg +
      '</div>';
    }
    return '<div class="board-photo-attach" id="boardPhotoAttach">' +
      '<input type="file" id="boardPhotoInput" class="board-photo-input" accept="image/*" hidden>' +
      '<button type="button" class="board-photo-btn" id="btnBoardPhotoPick"' + (busy ? ' disabled' : '') + '>' + (busy ? '압축 중…' : '📷 사진 첨부 (1장)') + '</button>' +
      '<div class="board-photo-sub">최대 800px · 자동 압축(JPEG) · 1장</div>' +
      msg +
    '</div>';
  }
  function renderBoardPhotoAttach() {
    var wrap = document.getElementById('boardPhotoAttachWrap');
    if (!wrap) return false;
    wrap.innerHTML = boardPhotoAttachHtml();
    return true;
  }
  function handleBoardPhotoFile(file) {
    if (!file) { boardState.photoBusy = false; boardState.photoError = ''; renderBoardPhotoAttach(); return Promise.resolve(null); }
    var type = String((file && file.type) || '').toLowerCase();
    var name = String((file && file.name) || '');
    var size = Number(file && file.size) || 0;
    if ((type && type.indexOf('image/') !== 0) || (!type && !/\.(jpe?g|png|webp|gif)$/i.test(name))) {
      boardState.photoBusy = false; boardState.photoError = BOARD_IMG_ERR_TYPE; renderBoardPhotoAttach(); return Promise.resolve(null);
    }
    if (size > BOARD_IMG_MAX_INPUT_BYTES) {
      boardState.photoBusy = false; boardState.photoError = BOARD_IMG_ERR_SIZE; renderBoardPhotoAttach(); return Promise.resolve(null);
    }
    boardState.photoBusy = true; boardState.photoError = '';
    renderBoardPhotoAttach();
    return boardCompressImageFile(file).then(function (dataUrl) {
      var safe = boardSafeImageDataUrl(dataUrl);
      boardState.photoBusy = false;
      if (!safe) { boardState.photoError = BOARD_IMG_ERR_FAIL; renderBoardPhotoAttach(); return null; }
      boardState.photoData = safe;
      boardState.photoError = '';
      renderBoardPhotoAttach();
      return safe;
    }, function (err) {
      boardState.photoBusy = false;
      boardState.photoError = (err && err.message) ? String(err.message) : BOARD_IMG_ERR_FAIL;
      renderBoardPhotoAttach();
      return null;
    });
  }
  function removeBoardPhoto() {
    boardState.photoData = null; boardState.photoBusy = false; boardState.photoError = '';
    renderBoardPhotoAttach();
    return true;
  }
  function boardCardPhotoHtml(dataUrl) {
    var safe = boardSafeImageDataUrl(dataUrl);
    if (!safe) return '';
    return '<div class="board-card-photo" data-board-photo-card="1">' +
      '<img class="board-card-thumb" src="' + esc(safe) + '" alt="첨부 사진">' +
      '<span class="board-photo-badge">📷 사진</span>' +
    '</div>';
  }
  function openBoardPhotoViewer(dataUrl) {
    var safe = boardSafeImageDataUrl(dataUrl);
    if (!safe) return false;
    var v = document.getElementById('boardPhotoViewer');
    var img = document.getElementById('boardPhotoViewerImg');
    if (!v || !img) return false;
    img.setAttribute('src', safe);
    boardState.photoViewerOpen = true;
    boardShowModal(v);
    return true;
  }
  function closeBoardPhotoViewer() {
    var v = document.getElementById('boardPhotoViewer');
    var img = document.getElementById('boardPhotoViewerImg');
    if (img) img.setAttribute('src', '');
    if (v) boardHideModal(v);
    boardState.photoViewerOpen = false;
    return true;
  }
  function openBoardDetailPhoto() {
    var post = findBoardPost(boardState.detailId);
    if (!post) return false;
    var parsed = boardParseContent(post.content || '');
    if (!parsed.image) return false;
    return openBoardPhotoViewer(parsed.image);
  }
  function onBoardBodyChange(e) {
    var t = e && e.target;
    if (!t || t.id !== 'boardPhotoInput') return;
    var files = t.files;
    var file = (files && files.length) ? files[0] : null;
    handleBoardPhotoFile(file);
  }

  /* ---------- Supabase REST (boardHttpCall 은 호스트 파일에서 정의: 네이티브 브리지/ fetch) ---------- */
  function boardApi(method, path, bodyObj) {
    /* boardHttpCall(method, path, headers, body): 앱은 Supabase REST 직접 호출, 미리보기는 백엔드 api/board 프록시 */
    var headers = { 'apikey': BOARD_API_KEY, 'Accept': 'application/json' };
    var body = null;
    if (bodyObj !== undefined && bodyObj !== null) {
      headers['Content-Type'] = 'application/json';
      try { body = JSON.stringify(bodyObj); } catch (e) { body = ''; }
    }
    headers['Prefer'] = 'return=representation';
    return Promise.resolve().then(function () {
      return boardHttpCall(method, path, headers, body);
    }).then(function (r) {
      var txtP = (r && typeof r.text === 'function') ? r.text() : '';
      return Promise.resolve(txtP).then(function (t) {
        var data = null;
        if (t) { try { data = JSON.parse(String(t)); } catch (e) { data = null; } }
        if (!r || !r.ok) {
          var err = new Error('board http ' + (r && r.status));
          err.status = r && r.status;
          err.body = data || t;
          throw err;
        }
        return data;
      });
    });
  }

  function findBoardPost(id) {
    var n = Number(id);
    for (var i = 0; i < boardState.posts.length; i++) if (Number(boardState.posts[i].id) === n) return boardState.posts[i];
    return null;
  }
  function boardCommentsFor(id) {
    var k = String(id);
    var arr = boardState.commentsByPost[k];
    if (!arr) {
      var p = findBoardPost(id);
      arr = p && p._comments ? p._comments : [];
      boardState.commentsByPost[k] = arr;
    }
    return arr.slice().sort(function (a, b) {
      var ta = Date.parse(String((a && a.created_at) || '')) || 0;
      var tb = Date.parse(String((b && b.created_at) || '')) || 0;
      return (ta - tb) || ((Number(a && a.id) || 0) - (Number(b && b.id) || 0));
    });
  }
  function boardFindComment(id) {
    var n = Number(id);
    var keys = Object.keys(boardState.commentsByPost);
    for (var k = 0; k < keys.length; k++) {
      var arr = boardState.commentsByPost[keys[k]] || [];
      for (var i = 0; i < arr.length; i++) if (Number(arr[i] && arr[i].id) === n) return arr[i];
    }
    return null;
  }
  function boardVisiblePosts() {
    /* 📌 v2.1.3: 공지사항 화면은 category === '공지' 글만, 자유게시판은 공지 글을 제외한 일반 글만 */
    /* 💬 v2.1.5: 실시간 채팅(category === '실시간채팅') 글은 자유게시판·공지사항 어디에도 보이지 않는다 */
    if (boardIsNoticeMode()) {
      return boardSortPosts(boardState.posts.filter(function (p) { return boardIsNotice(p) && !chatIsChatPost(p); }));
    }
    var base = boardState.posts.filter(function (p) { return !boardIsNotice(p) && !chatIsChatPost(p); });
    var list = (boardState.cat === '전체' || BOARD_TABS.indexOf(boardState.cat) < 0)
      ? base
      : base.filter(function (p) { return String(p.category || '') === boardState.cat; });
    return boardSortPosts(list);   // 📌 v2.0.6: 최신순(같으면 id 큰 순)
  }
  /* 🐜 v2.0.6: 작성자 닉네임 링크 (탭 → 다른 개미 프로필 모달) */
  function boardAuthorLinkHtml(nick, level) {
    var n = boardTrimNick(nick || '') || '개미';
    return '<span class="board-author-link" role="button" tabindex="0" data-board-author="' + esc(n) + '" data-board-author-lv="' + esc(level || '') + '">';
  }

  /* ---------- 좋아요 1기기 1회 ---------- */
  function boardLikedMap() {
    try {
      var raw = localStorage.getItem(BOARD_LIKED_KEY);
      var m = raw ? JSON.parse(raw) : {};
      return (m && typeof m === 'object') ? m : {};
    } catch (e) { return {}; }
  }
  function isBoardPostLiked(id) { return !!boardLikedMap()[String(id)]; }
  function markBoardPostLiked(id) {
    try {
      var m = boardLikedMap();
      m[String(id)] = Date.now();
      localStorage.setItem(BOARD_LIKED_KEY, JSON.stringify(m));
    } catch (e) {}
  }

  /* ---------- 렌더 ---------- */
  function boardNickLockHtml() {
    return '<div class="board-nick-lock" id="boardNickLock">' +
      '<div class="board-nick-lock-msg">내 개미 정보에서 닉네임을 먼저 정해 주세요!</div>' +
      '<button type="button" class="board-nick-go" id="btnBoardGoNick">🐜 닉네임 정하러 가기</button>' +
    '</div>';
  }
  function boardDeletePinRowHtml() {
    var pr = boardState.pinPrompt || {};
    return '<div class="board-pin-row" id="boardPinRow">' +
      '<input id="boardDeletePin" class="board-pin" type="text" inputmode="numeric" maxlength="4" placeholder="삭제 비밀번호 4자리" aria-label="삭제 비밀번호 4자리">' +
      '<button type="button" class="board-mini-btn ok" id="btnBoardDelConfirm">확인</button>' +
      '<button type="button" class="board-mini-btn cancel" id="btnBoardDelCancel">취소</button>' +
    '</div>' +
    '<div class="board-msg err" id="boardDeleteMsg">' + esc(pr.error || '') + '</div>';
  }
  function boardCommentHtml(c) {
    var a = boardParseAuthor(c.nickname);
    var cid = Number(c.id);
    var prompt = boardState.pinPrompt && boardState.pinPrompt.type === 'comment' && Number(boardState.pinPrompt.id) === cid;
    return '<div class="board-comment" data-board-comment="' + esc(String(cid)) + '">' +
      '<div class="board-comment-top">' + boardAuthorLinkHtml(a.nick, a.level) + '<b>' + esc(a.nick || '개미') + '</b>' +
        (a.level ? '<span class="board-lv">' + esc(a.level) + '</span>' : '') +
        boardTitleBadgeHtml(a.title) +
        boardAuthorBadgeHtml(a.nick) + '</span>' +
        '<span class="board-comment-time">· ' + esc(boardTimeText(c.created_at)) + '</span>' +
        '<button type="button" class="board-comment-del" data-board-del-comment="' + esc(String(cid)) + '">삭제</button></div>' +
      '<div class="board-comment-text">' + esc(c.content || '') + '</div>' +
      (prompt ? boardDeletePinRowHtml() : '') +
    '</div>';
  }
  function boardCardHtml(post) {
    var a = boardParseAuthor(post.nickname);
    var cat = String(post.category || '자유');
    var notice = boardIsNotice(post);
    var comments = boardCommentsFor(post.id);
    var parsed = boardParseContent(post.content || '');   // 📊 v2.0.6 수익인증 카드 + 📷 v2.0.9 사진 마커 파싱
    var cardHtml = parsed.card ? boardProfitCardHtml(parsed.card) : '';
    var photoHtml = parsed.image ? boardCardPhotoHtml(parsed.image) : '';
    var previewText = parsed.text || '';
    /* 📌 v2.0.9: 공지 글은 좋아요·댓글 수 대신 `📌 필독 공지` 표시 */
    var statsHtml = notice
      ? '<span class="board-stats board-notice-stats">📌 필독 공지</span>'
      : '<span class="board-stats">좋아요 ' + esc(String(Number(post.likes) || 0)) + ' · 댓글 ' + comments.length + ' · ' + esc(boardTimeText(post.created_at)) + '</span>';
    return '<button type="button" class="board-card' + (notice ? ' notice' : '') + '" data-board-post="' + esc(String(post.id)) + '">' +
      '<div class="board-card-top"><span class="board-cat cat-' + boardCatKey(cat) + '">' + esc(boardCatLabel(cat)) + '</span></div>' +
      '<div class="board-card-title">' + esc(post.title || '') + '</div>' +
      (previewText ? '<div class="board-card-preview">' + esc(previewText) + '</div>' : '') +
      photoHtml +
      cardHtml +
      '<div class="board-card-meta">' +
        '<span class="board-author">' + boardAuthorLinkHtml(a.nick, a.level) + '<b>' + esc(a.nick || '개미') + '</b>' +
          (a.level ? '<span class="board-lv">' + esc(a.level) + '</span>' : '') + boardTitleBadgeHtml(a.title) + boardAuthorBadgeHtml(a.nick) + '</span></span>' +
        statsHtml +
      '</div>' +
    '</button>';
  }
  function boardListViewHtml() {
    if (boardState.status === 'loading' || boardState.status === 'idle') {
      return '<div class="board-state" id="boardStateLoading">' + esc(boardListName()) + '을 불러오는 중…</div>';
    }
    if (boardState.status === 'error') {
      return '<div class="board-state board-state-error" id="boardStateError">' +
        '<div class="board-state-title">' + esc(boardListName()) + '을 불러오지 못했어요</div>' +
        '<div class="board-state-sub">' + esc(boardState.error || '네트워크 연결을 확인해 주세요.') + '</div>' +
        '<button type="button" class="board-retry-btn" id="btnBoardRetry">↻ 다시 시도</button>' +
      '</div>';
    }
    if (boardIsNoticeMode()) {
      /* 📌 v2.1.3: 공지사항 전용 목록 — category === '공지' 글만 */
      var nlist = boardVisiblePosts();
      if (!nlist.length) {
        return '<div class="board-state" id="boardStateEmpty">' +
          '<div class="board-state-title">아직 올라온 공지가 없어요</div>' +
          '<div class="board-state-sub">관리자가 공지를 올리면 여기에 보여요.</div>' +
        '</div>';
      }
      return nlist.map(boardCardHtml).join('');
    }
    if (!boardState.posts.length) {
      return '<div class="board-state" id="boardStateEmpty">' +
        '<div class="board-state-title">아직 올라온 글이 없어요</div>' +
        '<div class="board-state-sub">첫 글을 남겨 보세요!</div>' +
      '</div>';
    }
    var list = boardVisiblePosts();
    if (!list.length) {
      return '<div class="board-state" id="boardStateEmpty">' +
        '<div class="board-state-title">이 말머리에 아직 글이 없어요</div>' +
        '<div class="board-state-sub">다른 말머리를 골라 보거나 첫 글을 남겨 보세요!</div>' +
      '</div>';
    }
    return list.map(boardCardHtml).join('');
  }
  function boardDetailHtml() {
    var post = findBoardPost(boardState.detailId);
    var back = '<button type="button" class="board-back" data-board-back="list">← 목록</button>';
    if (!post) {
      return back + '<div class="board-state" id="boardStateMissing">' +
        '<div class="board-state-title">글을 찾을 수 없어요</div>' +
        '<div class="board-state-sub">삭제되었거나 목록에 없어요.</div></div>';
    }
    var a = boardParseAuthor(post.nickname);
    var cat = String(post.category || '자유');
    var notice = boardIsNotice(post);
    var adminSession = authIsAdminSession();
    var parsedDetail = boardParseContent(post.content || '');   // 📊 v2.0.6 수익인증 카드 + 📷 v2.0.9 사진
    var detailCardHtml = parsedDetail.card ? boardProfitCardHtml(parsedDetail.card) : '';
    var detailPhotoHtml = parsedDetail.image ? (
      '<div class="board-detail-photo" id="boardDetailPhoto">' +
        '<img class="board-detail-img" src="' + esc(parsedDetail.image) + '" alt="첨부 사진 (탭하면 크게 보기)" data-board-photo-open="1">' +
        '<div class="board-photo-tip">사진을 누르면 크게 볼 수 있어요</div>' +
      '</div>'
    ) : '';
    var detailText = parsedDetail.text || '';
    var comments = boardCommentsFor(post.id);
    var liked = isBoardPostLiked(post.id);
    var pinRow = (boardState.pinPrompt && boardState.pinPrompt.type === 'post' && Number(boardState.pinPrompt.id) === Number(post.id)) ? boardDeletePinRowHtml() : '';
    /* 📌 v2.0.9: 공지 글의 삭제 버튼은 관리자 계정으로 로그인했을 때만 보인다 */
    var delBtnHtml = (notice && !adminSession) ? '' : '<button type="button" class="board-del-btn" data-board-del-post="' + esc(String(post.id)) + '">🗑 삭제</button>';
    /* 📌 v2.1.1: 공지글은 관리자 계정으로 로그인했을 때만 `✏️ 수정` 버튼을 삭제 옆에 표시 */
    var editBtnHtml = (notice && adminSession) ? '<button type="button" class="board-edit-btn" data-board-edit-post="' + esc(String(post.id)) + '">✏️ 수정</button>' : '';
    var detailActionsHtml = (editBtnHtml || delBtnHtml) ? '<span class="board-detail-actions">' + editBtnHtml + delBtnHtml + '</span>' : '';
    var commentsHtml = comments.length ? comments.map(boardCommentHtml).join('') : '<div class="board-comments-empty">아직 댓글이 없어요. 첫 댓글을 남겨 보세요!</div>';
    var formHtml = getAntNickname() ? (
      '<div class="board-comment-form">' +
        '<input id="boardCommentInput" class="board-input" type="text" maxlength="300" placeholder="댓글을 입력하세요...">' +
        '<input id="boardCommentPin" class="board-pin" type="text" inputmode="numeric" maxlength="4" placeholder="비번 4자리">' +
        '<button type="button" class="board-submit" id="btnBoardCommentSubmit">등록</button>' +
      '</div>' +
      '<div class="board-msg" id="boardCommentMsg"></div>'
    ) : boardNickLockHtml();
    /* 📌 v2.0.9: 공지 글은 좋아요 버튼·댓글 영역을 숨기고 안내 문구만 표시 */
    var likeHtml = notice ? '' : '<button type="button" class="board-like-btn' + (liked ? ' liked' : '') + '" id="btnBoardLike" data-board-like="' + esc(String(post.id)) + '" aria-pressed="' + (liked ? 'true' : 'false') + '">👍 좋아요 ' + esc(String(Number(post.likes) || 0)) + '</button>';
    var commentsSectionHtml = notice
      ? '<div class="board-notice-lock" id="boardNoticeLock">' + esc(BOARD_NOTICE_LOCK_MSG) + '</div>'
      : '<div class="board-comment-head" id="boardCommentHead">댓글 ' + comments.length + '개</div>' +
        '<div class="board-comments" id="boardComments">' + commentsHtml + '</div>' +
        formHtml;
    return back +
      '<div class="board-detail' + (notice ? ' notice' : '') + '" data-board-detail="' + esc(String(post.id)) + '">' +
        '<div class="board-detail-top"><span class="board-cat cat-' + boardCatKey(cat) + '">' + esc(boardCatLabel(cat)) + '</span>' + detailActionsHtml + '</div>' +
        '<div class="board-detail-title">' + esc(post.title || '') + '</div>' +
        '<div class="board-detail-meta">' + boardAuthorLinkHtml(a.nick, a.level) + esc(a.nick || '개미') + (a.level ? ' (' + esc(a.level) + ')' : '') + boardTitleBadgeHtml(a.title) + boardAuthorBadgeHtml(a.nick) + '</span> · ' + esc(boardDateTimeText(post.created_at)) + '</div>' +
        (detailCardHtml ? '<div class="board-detail-profit">' + detailCardHtml + '</div>' : '') +
        detailPhotoHtml +
        (detailText ? '<div class="board-detail-content">' + esc(detailText) + '</div>' : '') +
        likeHtml +
        pinRow +
        '<div class="board-msg" id="boardDetailMsg"></div>' +
      '</div>' +
      commentsSectionHtml;
  }
  function boardWriteHtml() {
    var editing = boardState.editingPostId != null;
    var editPost = editing ? findBoardPost(boardState.editingPostId) : null;
    if (editing && (!editPost || !boardIsNotice(editPost))) { editing = false; boardState.editingPostId = null; editPost = null; }
    var editParsed = editPost ? boardParseContent(editPost.content || '') : null;
    var noticeMode = boardIsNoticeMode();
    var headTitle = editing ? '✏️ 공지 수정' : (noticeMode ? '📌 공지 작성' : '✏️ 글쓰기');
    var head = '<button type="button" class="board-back" data-board-back="' + (editing ? 'detail' : 'list') + '">← ' + (editing ? '상세' : '목록') + '</button>' +
      '<div class="board-write-head" id="boardWriteHead">' + headTitle + '</div>';
    /* 📌 v2.1.3 (steering): 공지사항 작성은 관리자 계정만 — 화면에서도 폼 대신 차단 안내 */
    if (!editing && noticeMode && !authIsAdminSession()) {
      return head + '<div class="board-state" id="boardNoticeWriteLock">' +
        '<div class="board-state-title">공지사항 작성은 관리자만 할 수 있어요</div>' +
        '<div class="board-state-sub">' + esc(BOARD_NOTICE_WRITE_LOCK_MSG) + '</div>' +
      '</div>';
    }
    var nick = getAntNickname();
    if (!nick) return head + boardNickLockHtml();
    var p = computeAntProfile();
    var lv = (p && p.levelText) ? p.levelText : 'Lv.1';
    var allowed = boardWriteCats();
    if (editing || noticeMode) {
      /* 📌 v2.1.3: 공지사항 화면·공지 수정 모드 — 말머리는 `📌 공지` 로 고정 */
      boardState.writeCat = BOARD_NOTICE_CAT;
    } else if (allowed.indexOf(boardState.writeCat) < 0) {
      boardState.writeCat = '자유';
    }
    var cats = (editing || noticeMode)
      ? '<button type="button" class="board-wcat wcat-notice active" disabled>' + esc(boardCatLabel(BOARD_NOTICE_CAT)) + '</button>'
      : allowed.map(function (c) {
          var extra = (c === BOARD_NOTICE_CAT) ? ' wcat-notice' : '';
          return '<button type="button" class="board-wcat' + extra + (boardState.writeCat === c ? ' active' : '') + '" data-board-wcat="' + esc(c) + '">' + esc(boardCatLabel(c)) + '</button>';
        }).join('');
    var isProfitCat = (!editing && boardState.writeCat === '수익인증');
    if (!isProfitCat) boardState.profitAttach = null;
    var busyText = editing ? '수정 중…' : '등록 중…';
    var msgIsBusy = (boardState.writeError === '등록 중…' || boardState.writeError === '수정 중…');
    var submitText = boardState.writeBusy ? busyText : (editing ? '수정 완료' : '등록');
    var pinFieldHtml = editing ? '' :
      '<label class="board-write-label" for="boardWritePin">삭제 비밀번호 (숫자 4자리)</label>' +
      '<input id="boardWritePin" class="board-pin" type="text" inputmode="numeric" maxlength="4" placeholder="숫자 4자리">';
    return head +
      '<div class="board-write-author">작성자 <b>' + esc(nick) + '</b><span class="board-lv">' + esc(lv) + '</span>' + boardAuthorBadgeHtml(nick) + '<span>· 내 개미 정보에서 자동 적용</span></div>' +
      '<div class="board-wcats" id="boardWriteCats">' + cats + '</div>' +
      '<div id="boardProfitAttachWrap">' + (isProfitCat ? boardProfitAttachHtml() : '') + '</div>' +
      '<input id="boardWriteTitle" class="board-input" type="text" maxlength="60" placeholder="제목을 입력하세요" value="' + esc(editPost ? String(editPost.title || '') : '') + '">' +
      '<label class="board-write-label" for="boardWriteContent">내용</label>' +
      '<textarea id="boardWriteContent" class="board-textarea" maxlength="2000" placeholder="내용을 입력하세요">' + esc(editParsed ? (editParsed.text || '') : '') + '</textarea>' +
      '<div id="boardPhotoAttachWrap">' + boardPhotoAttachHtml() + '</div>' +
      pinFieldHtml +
      '<div class="board-msg' + (boardState.writeError && !msgIsBusy ? ' err' : '') + '" id="boardWriteMsg">' + esc(boardState.writeError || '') + '</div>' +
      '<div class="board-write-actions">' +
        '<button type="button" class="board-submit" id="btnBoardSubmit"' + (boardState.writeBusy ? ' disabled' : '') + '>' + submitText + '</button>' +
        '<button type="button" class="board-mini-btn cancel" id="btnBoardCancel">취소</button>' +
      '</div>';
  }
  function renderBoardTabs() {
    var tabsEl = boardEl('boardTabs');
    if (!tabsEl) return;
    if (boardIsNoticeMode()) {
      /* 📌 v2.1.3: 공지사항 화면에는 말머리 탭이 없다 (공지 글만 모아 보여줌) */
      tabsEl.innerHTML = '';
      tabsEl.style.display = 'none';
      return;
    }
    tabsEl.style.display = '';
    tabsEl.innerHTML = BOARD_TABS.map(function (c) {
      return '<button type="button" class="board-tab' + (boardState.cat === c ? ' active' : '') + '" data-board-cat="' + esc(c) + '" role="tab" aria-selected="' + (boardState.cat === c ? 'true' : 'false') + '">' + esc(boardCatLabel(c)) + '</button>';
    }).join('');
  }
  function renderBoard() {
    renderBoardTabs();
    var body = boardEl('boardBody');
    if (!body) return;
    if (boardState.view === 'detail') body.innerHTML = boardDetailHtml();
    else if (boardState.view === 'write') body.innerHTML = boardWriteHtml();
    else body.innerHTML = boardListViewHtml();
    var wb = boardEl('btnBoardWrite');
    if (wb) {
      var noticeMode = boardIsNoticeMode();
      var admin = !!authIsAdminSession();
      var showWrite = boardState.view === 'list' && (!noticeMode || admin);
      wb.style.display = showWrite ? '' : 'none';
      if (noticeMode) {
        /* 📌 v2.1.3 (steering): 일반 회원은 공지사항 작성 버튼 자체가 보이지 않는다 */
        wb.textContent = '+ 공지 작성';
        wb.disabled = !showWrite;
        if (wb.setAttribute) wb.setAttribute('aria-hidden', showWrite ? 'false' : 'true');
      }
    }
  }

  /* ---------- 동작 ---------- */
  function loadBoardPosts(force) {
    if (boardState.status === 'loading' && !force && boardLoadPromise) return boardLoadPromise;
    boardState.status = 'loading';
    boardState.error = '';
    if (boardState.view === 'list') renderBoard();
    boardLoadPromise = Promise.all([
      boardApi('GET', 'board_posts?select=*&category=neq.' + encodeURIComponent(BOARD_CHAT_CAT) + '&order=created_at.desc&limit=100', null),
      boardApi('GET', 'board_comments?select=*&order=created_at.asc&limit=500', null)
    ]).then(function (res) {
      var posts = Array.isArray(res[0]) ? res[0] : [];
      /* 💬 v2.1.5: 서버 필터(neq.실시간채팅) + 클라이언트 필터로 채팅 글이 게시판에 절대 섞이지 않게 한다 */
      posts = posts.filter(function (p) { return p && !chatIsChatPost(p); });
      var comments = Array.isArray(res[1]) ? res[1] : [];
      var map = {};
      for (var ci = 0; ci < comments.length; ci++) {
        var c = comments[ci];
        if (!c) continue;
        var ck = String(c.post_id);
        if (!map[ck]) map[ck] = [];
        map[ck].push(c);
      }
      for (var pi = 0; pi < posts.length; pi++) {
        var p = posts[pi];
        p.id = Number(p.id);
        p.likes = Number(p.likes) || 0;
        p._comments = map[String(p.id)] || [];
      }
      boardState.posts = posts;
      boardState.commentsByPost = map;
      boardState.status = 'ready';
      boardState.loadedAt = Date.now();
      if (boardState.open && boardIsNoticeMode()) markNoticesSeen();
      renderBoard();
      return posts;
    }, function () {
      boardState.status = 'error';
      boardState.error = boardListName() + '을 불러오지 못했어요. 네트워크 연결을 확인해 주세요.';
      renderBoard();
      return null;
    });
    return boardLoadPromise;
  }

  function openBoard() {
    boardCloseDrawerSafe();
    if (chatState.open) closeChat();   // 💬 v2.1.5: 실시간 채팅이 열려 있으면 닫는다
    boardState.mode = 'board';   // 📌 v2.1.3: 자유게시판 모드 (공지 글 제외)
    boardState.open = true;
    boardState.view = 'list';
    if (BOARD_TABS.indexOf(boardState.cat) < 0) boardState.cat = '전체';
    boardState.pinPrompt = null;
    boardState.writeError = '';
    boardState.editingPostId = null;   // 📌 v2.1.1: 수정 모드 초기화
    boardState.profitAttach = null;   // 📊 v2.0.6: 첨부 선택 초기화
    boardState.photoData = null; boardState.photoBusy = false; boardState.photoError = '';   // 📷 v2.0.9: 사진 첨부 초기화
    closeBoardPhotoViewer();
    boardResetBoardInputs();
    var otherBody = document.getElementById('noticeBody');
    if (otherBody) otherBody.innerHTML = '';   // 공지사항 모달 본문 비움 (동적 id 중복 방지)
    var nmodal = document.getElementById('noticeBoardModal');
    if (nmodal && boardModalShown(nmodal)) boardHideModal(nmodal);   // 📌 v2.1.3: 공지사항 모달이 열려 있으면 닫는다
    var modal = document.getElementById('boardModal');
    if (modal) boardShowModal(modal);
    renderBoard();
    return loadBoardPosts(true);
  }
  /* 📌 v2.1.3: 📌 공지사항 전용 화면 (#noticeBoardModal) — category === '공지' 글만 표시 */
  function openNoticeBoard() {
    boardCloseDrawerSafe();
    if (chatState.open) closeChat();   // 💬 v2.1.5: 실시간 채팅이 열려 있으면 닫는다
    boardState.mode = 'notice';
    boardState.open = true;
    boardState.view = 'list';
    boardState.cat = '전체';
    boardState.pinPrompt = null;
    boardState.writeError = '';
    boardState.editingPostId = null;
    boardState.profitAttach = null;
    boardState.photoData = null; boardState.photoBusy = false; boardState.photoError = '';
    closeBoardPhotoViewer();
    boardResetBoardInputs();
    var otherBody = document.getElementById('boardBody');
    if (otherBody) otherBody.innerHTML = '';   // 자유게시판 모달 본문 비움 (동적 id 중복 방지)
    var bmodal = document.getElementById('boardModal');
    if (bmodal && boardModalShown(bmodal)) boardHideModal(bmodal);   // 📌 v2.1.3: 자유게시판 모달이 열려 있으면 닫는다
    var modal = document.getElementById('noticeBoardModal');
    if (modal) boardShowModal(modal);
    markNoticesSeen();   // 공지사항을 열면 안 읽은 배지 즉시 숨김(0)
    renderBoard();
    var p = loadBoardPosts(true);
    refreshNoticeUnreadCount(true);
    return p;
  }
  function closeNoticeBoard() { return closeBoard(); }
  function boardResetBoardInputs() {
    try {
      var t = document.getElementById('boardWriteTitle'); if (t) t.value = '';
      var ct = document.getElementById('boardWriteContent'); if (ct) ct.value = '';
      var pn = document.getElementById('boardWritePin'); if (pn) pn.value = '';
    } catch (e) {}
  }
  function closeBoard() {
    var wasNotice = boardIsNoticeMode();
    boardState.open = false;
    boardState.pinPrompt = null;
    closeBoardPhotoViewer();
    var modal = boardActiveModalEl();
    if (modal) boardHideModal(modal);
    if (wasNotice) {
      var nb = document.getElementById('noticeBody');
      if (nb) nb.innerHTML = '';
    }
    boardState.mode = 'board';
    return true;
  }
  function isBoardOpen() {
    if (!boardState.open) return false;
    var modal = boardActiveModalEl();
    if (!modal) return boardState.open;
    return boardModalShown(modal);
  }
  function isNoticeBoardOpen() {
    return !!(boardState.open && boardIsNoticeMode() && isBoardOpen());
  }
  function boardGoList() {
    boardState.view = 'list';
    boardState.pinPrompt = null;
    boardState.writeError = '';
    boardState.editingPostId = null;   // 📌 v2.1.1: 수정 모드 해제
    closeBoardPhotoViewer();
    renderBoard();
  }
  function openBoardDetail(id) {
    var post = findBoardPost(id);
    if (!post) return false;
    /* 📌 v2.1.3: 공지 글은 공지사항 화면에서만, 일반 글은 자유게시판에서만 연다 */
    if (boardIsNotice(post) !== boardIsNoticeMode()) return false;
    boardState.detailId = Number(id);
    boardState.view = 'detail';
    boardState.pinPrompt = null;
    boardState.editingPostId = null;   // 📌 v2.1.1: 수정 모드 해제
    renderBoard();
    return true;
  }
  function openBoardWrite() {
    /* 📌 v2.1.3 (steering): 공지사항 작성은 관리자 계정(authIsAdminSession)만 — 함수 레벨에서도 무조건 차단 */
    if (boardIsNoticeMode() && !authIsAdminSession()) {
      boardState.writeError = BOARD_NOTICE_WRITE_LOCK_MSG;
      boardSetMsg('boardWriteMsg', boardState.writeError, true);
      boardToast(BOARD_NOTICE_WRITE_LOCK_MSG);
      return false;
    }
    boardState.view = 'write';
    boardState.pinPrompt = null;
    boardState.writeError = '';
    boardState.editingPostId = null;   // 📌 v2.1.1: 새 글쓰기(수정 모드 아님)
    boardState.profitAttach = null;   // 📊 v2.0.6
    boardState.photoData = null; boardState.photoBusy = false; boardState.photoError = '';   // 📷 v2.0.9
    if (boardIsNoticeMode()) boardState.writeCat = BOARD_NOTICE_CAT;
    else if (boardWriteCats().indexOf(boardState.writeCat) < 0) boardState.writeCat = '자유';
    boardResetBoardInputs();
    renderBoard();
    return true;
  }
  /* 📌 v2.1.1: 공지글 관리자 전용 수정 — 상세 화면의 `✏️ 수정` → 글쓰기 화면을 수정 모드(editingPostId)로 열어
   * 기존 제목 · 본문 · 첨부 사진(미리보기 유지/교체/제거)을 채운다. 관리자 계정이 아니면 차단. */
  function openBoardEditPost(id) {
    var post = findBoardPost(id);
    if (!post) return false;
    if (!boardIsNotice(post)) {
      boardSetMsg('boardDetailMsg', '공지글만 수정할 수 있어요.', true);
      return false;
    }
    /* 📌 v2.1.3 (steering): 공지사항 수정은 관리자 계정만 · 공지사항 화면에서만 */
    if (!authIsAdminSession()) {
      boardSetMsg('boardDetailMsg', BOARD_NOTICE_EDIT_LOCK_MSG, true);
      boardToast(BOARD_NOTICE_EDIT_LOCK_MSG);
      return false;
    }
    if (!boardIsNoticeMode()) {
      var editModeMsg = '공지사항은 📌 공지사항 메뉴에서만 수정할 수 있어요.';
      boardSetMsg('boardDetailMsg', editModeMsg, true);
      boardToast(editModeMsg);
      return false;
    }
    var parsed = boardParseContent(post.content || '');
    boardState.editingPostId = Number(post.id);
    boardState.detailId = Number(post.id);
    boardState.view = 'write';
    boardState.pinPrompt = null;
    boardState.writeError = '';
    boardState.writeCat = BOARD_NOTICE_CAT;
    boardState.profitAttach = null;
    boardState.photoData = parsed.image || '';   // 📷 기존 첨부 사진 미리보기 유지(교체·제거 가능)
    boardState.photoBusy = false;
    boardState.photoError = '';
    renderBoard();
    return true;
  }
  function boardCancelEdit() {
    var id = boardState.editingPostId;
    boardState.editingPostId = null;
    boardState.writeError = '';
    boardState.photoData = null; boardState.photoBusy = false; boardState.photoError = '';
    boardState.profitAttach = null;
    if (id != null && findBoardPost(id)) {
      boardState.detailId = Number(id);
      boardState.view = 'detail';
    } else {
      boardState.view = 'list';
    }
    renderBoard();
  }
  function setBoardCat(cat) {
    /* 📌 v2.1.3: 공지사항 화면에는 말머리 탭이 없고, 자유게시판 탭에도 `공지`가 없다 */
    if (boardIsNoticeMode()) return;
    if (BOARD_TABS.indexOf(cat) < 0) return;
    boardState.cat = cat;
    if (boardState.view !== 'list') boardState.view = 'list';
    renderBoard();
  }
  function setBoardWriteCat(cat) {
    if (boardState.editingPostId != null) return;   // 📌 v2.1.1: 공지글 수정 중에는 말머리 변경 불가
    if (boardIsNoticeMode()) return;   // 📌 v2.1.3: 공지사항 글쓰기는 `공지` 고정
    if (boardWriteCats().indexOf(cat) < 0) return;
    /* 📊 v2.0.6: 말머리에 따라 `📊 내 수익 종목 첨부` 영역을 켜고 끄므로 다시 그린다 — 입력 중인 값은 보존 */
    var tEl = document.getElementById('boardWriteTitle');
    var cEl = document.getElementById('boardWriteContent');
    var pEl = document.getElementById('boardWritePin');
    var keepTitle = tEl ? tEl.value : '';
    var keepContent = cEl ? cEl.value : '';
    var keepPin = pEl ? pEl.value : '';
    boardState.writeCat = cat;
    if (cat !== '수익인증') boardState.profitAttach = null;
    boardState.writeError = '';
    renderBoard();
    var t2 = document.getElementById('boardWriteTitle'); if (t2) t2.value = keepTitle;
    var c2 = document.getElementById('boardWriteContent'); if (c2) c2.value = keepContent;
    var p2 = document.getElementById('boardWritePin'); if (p2) p2.value = keepPin;
  }
  function onBoardProfitPick(key) { return toggleBoardProfitAttach(key); }
  function boardSetMsg(elId, text, isErr) {
    var el = document.getElementById(elId);
    if (el) {
      el.textContent = text || '';
      el.className = 'board-msg' + (isErr ? ' err' : (text ? ' ok' : ''));
    }
  }
  function boardGoNickname() {
    closeBoard();
    boardOpenAntProfileSafe();
    return true;
  }

  function submitBoardPost() {
    if (boardState.writeBusy) return Promise.resolve(null);
    var editing = boardState.editingPostId != null;
    var editPost = editing ? findBoardPost(boardState.editingPostId) : null;
    /* 📌 v2.1.3 (steering): category === '공지' 글은 관리자 계정(authIsAdminSession)이 아니면
     * 작성·수정 모두 어떤 경로로 부르든 무조건 차단한다 (함수 레벨 방어). */
    var postCategory = editing ? BOARD_NOTICE_CAT : (boardIsNoticeMode() ? BOARD_NOTICE_CAT : String(boardState.writeCat || '자유'));
    if (postCategory === BOARD_NOTICE_CAT && !authIsAdminSession()) {
      boardState.writeError = editing ? BOARD_NOTICE_EDIT_LOCK_MSG : BOARD_NOTICE_WRITE_LOCK_MSG;
      boardSetMsg('boardWriteMsg', boardState.writeError, true);
      boardToast(boardState.writeError);
      return Promise.resolve(null);
    }
    /* 📌 v2.1.1: 수정 모드 방어 — 관리자 계정 + 공지글만 수정 가능 */
    if (editing) {
      if (!authIsAdminSession()) {
        boardState.writeError = BOARD_NOTICE_EDIT_LOCK_MSG;
        boardSetMsg('boardWriteMsg', boardState.writeError, true);
        boardToast(BOARD_NOTICE_EDIT_LOCK_MSG);
        return Promise.resolve(null);
      }
      if (!editPost || !boardIsNotice(editPost)) {
        boardState.writeError = '수정할 공지글을 찾을 수 없어요.';
        boardSetMsg('boardWriteMsg', boardState.writeError, true);
        return Promise.resolve(null);
      }
      if (!boardIsNoticeMode()) {
        boardState.writeError = '공지사항은 📌 공지사항 메뉴에서만 수정할 수 있어요.';
        boardSetMsg('boardWriteMsg', boardState.writeError, true);
        boardToast(boardState.writeError);
        return Promise.resolve(null);
      }
    }
    /* 📌 v2.1.3: 자유게시판에서는 `공지` 말머리로 글을 쓸 수 없다 (공지 작성은 📌 공지사항 화면에서만) */
    if (!editing && !boardIsNoticeMode() && postCategory === BOARD_NOTICE_CAT) {
      boardState.writeError = '공지사항은 📌 공지사항 메뉴에서만 작성할 수 있어요.';
      boardSetMsg('boardWriteMsg', boardState.writeError, true);
      boardToast(boardState.writeError);
      return Promise.resolve(null);
    }
    var nick = getAntNickname();
    if (!nick) { boardState.writeError = '내 개미 정보에서 닉네임을 먼저 정해 주세요!'; boardSetMsg('boardWriteMsg', boardState.writeError, true); return Promise.resolve(null); }
    var titleEl = document.getElementById('boardWriteTitle');
    var contentEl = document.getElementById('boardWriteContent');
    var pinEl = document.getElementById('boardWritePin');
    var title = String(titleEl && titleEl.value != null ? titleEl.value : '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    var content = String(contentEl && contentEl.value != null ? contentEl.value : '').replace(/^\s+|\s+$/g, '');
    var pin = String(pinEl && pinEl.value != null ? pinEl.value : '').replace(/\s+/g, '');
    if (!title) { boardState.writeError = '제목을 입력해 주세요.'; boardSetMsg('boardWriteMsg', boardState.writeError, true); return Promise.resolve(null); }
    if (title.length > 60) { boardState.writeError = '제목은 60자 이내로 입력해 주세요.'; boardSetMsg('boardWriteMsg', boardState.writeError, true); return Promise.resolve(null); }
    if (!content) { boardState.writeError = '내용을 입력해 주세요.'; boardSetMsg('boardWriteMsg', boardState.writeError, true); return Promise.resolve(null); }
    if (content.length > 2000) { boardState.writeError = '내용은 2000자 이내로 입력해 주세요.'; boardSetMsg('boardWriteMsg', boardState.writeError, true); return Promise.resolve(null); }
    if (boardContainsProfanity(title) || boardContainsProfanity(content)) {
      boardState.writeError = BOARD_PROFANITY_MSG;
      boardSetMsg('boardWriteMsg', boardState.writeError, true);
      boardToast(BOARD_PROFANITY_MSG);
      return Promise.resolve(null);
    }
    if (boardState.photoBusy) { boardState.writeError = '사진을 압축하는 중이에요. 잠시 후 다시 눌러 주세요.'; boardSetMsg('boardWriteMsg', boardState.writeError, true); return Promise.resolve(null); }
    if (!editing && !/^\d{4}$/.test(pin)) { boardState.writeError = '삭제 비밀번호는 숫자 4자리로 입력해 주세요.'; boardSetMsg('boardWriteMsg', boardState.writeError, true); return Promise.resolve(null); }
    /* 📊 v2.0.6: 수익인증 말머리에서 고른 종목 + 📷 v2.0.9: 첨부 사진을 content 맨 앞에 마커로 붙여 저장 */
    var attach = (!editing && boardState.writeCat === '수익인증') ? boardState.profitAttach : null;
    var photo = boardSafeImageDataUrl(boardState.photoData || '');
    var contentParts = [];
    if (attach) contentParts.push(boardProfitMarker(attach));
    if (photo) { var imgMarker = boardImageMarker(photo); if (imgMarker) contentParts.push(imgMarker); }
    contentParts.push(content);
    var storedContent = contentParts.join('\n');
    if (editing) {
      /* 📌 v2.1.1: 공지글 수정 — Supabase board_posts?id=eq.{id} PATCH (제목·본문·사진만 갱신, 말머리·작성자·비번·좋아요 유지) */
      var editPid = Number(editPost.id);
      boardState.writeBusy = true;
      boardState.writeError = '수정 중…';
      boardSetMsg('boardWriteMsg', '수정 중…', false);
      var ebtn = document.getElementById('btnBoardSubmit');
      if (ebtn) { ebtn.disabled = true; ebtn.textContent = '수정 중…'; }
      return boardApi('PATCH', 'board_posts?id=eq.' + encodeURIComponent(String(editPid)), { title: title, content: storedContent }).then(function (data) {
        boardState.writeBusy = false;
        var erow = (Array.isArray(data) && data[0]) ? data[0] : data;
        editPost.title = (erow && erow.title != null) ? String(erow.title) : title;
        editPost.content = (erow && erow.content != null) ? String(erow.content) : storedContent;
        boardState.editingPostId = null;
        boardState.detailId = editPid;
        boardState.view = 'detail';
        boardState.pinPrompt = null;
        boardState.writeError = '';
        boardState.profitAttach = null;
        boardState.photoData = null; boardState.photoBusy = false; boardState.photoError = '';
        renderBoard();
        boardToast('공지글을 수정했어요.');
        return editPost;
      }, function () {
        boardState.writeBusy = false;
        boardState.writeError = '공지글을 수정하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.';
        boardSetMsg('boardWriteMsg', boardState.writeError, true);
        var ebtn2 = document.getElementById('btnBoardSubmit');
        if (ebtn2) { ebtn2.disabled = false; ebtn2.textContent = '수정 완료'; }
        return null;
      });
    }
    var payload = { nickname: boardAuthorValue(), category: postCategory, title: title, content: storedContent, likes: 0, pin_hash: sha256Hex(pin) };
    boardState.writeBusy = true;
    boardState.writeError = '등록 중…';
    boardSetMsg('boardWriteMsg', '등록 중…', false);
    var btn = document.getElementById('btnBoardSubmit');
    if (btn) { btn.disabled = true; btn.textContent = '등록 중…'; }
    return boardApi('POST', 'board_posts', payload).then(function (data) {
      boardState.writeBusy = false;
      var row = (Array.isArray(data) && data[0]) ? data[0] : data;
      if (!row || !row.id) throw new Error('빈 응답');
      row.id = Number(row.id);
      row.likes = Number(row.likes) || 0;
      row._comments = [];
      boardState.posts.unshift(row);
      boardState.commentsByPost[String(row.id)] = [];
      boardState.detailId = row.id;
      boardState.view = 'detail';
      boardState.pinPrompt = null;
      boardState.writeError = '';
      boardState.profitAttach = null;   // 📊 v2.0.6: 등록 후 첨부 초기화
      boardState.photoData = null; boardState.photoBusy = false; boardState.photoError = '';   // 📷 v2.0.9: 등록 후 사진 초기화
      if (boardIsNotice(postCategory)) { markNoticesSeen(); noticeSetLastSeenId(row.id); renderNoticeUnreadBadge(0); }
      renderBoard();
      boardToast('글을 등록했어요.');
      return row;
    }, function () {
      boardState.writeBusy = false;
      boardState.writeError = '글을 등록하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.';
      boardSetMsg('boardWriteMsg', boardState.writeError, true);
      var btn2 = document.getElementById('btnBoardSubmit');
      if (btn2) { btn2.disabled = false; btn2.textContent = '등록'; }
      return null;
    });
  }

  function submitBoardComment() {
    if (boardState.commentBusy) return Promise.resolve(null);
    var postId = boardState.detailId;
    var post = findBoardPost(postId);
    if (!post) return Promise.resolve(null);
    /* 📌 v2.0.9: 공지글에는 댓글을 작성할 수 없다 */
    if (boardIsNotice(post)) { boardSetMsg('boardCommentMsg', BOARD_NOTICE_LOCK_MSG, false); return Promise.resolve(null); }
    var nick = getAntNickname();
    if (!nick) { boardSetMsg('boardCommentMsg', '내 개미 정보에서 닉네임을 먼저 정해 주세요!', true); return Promise.resolve(null); }
    var inp = document.getElementById('boardCommentInput');
    var pinEl = document.getElementById('boardCommentPin');
    var content = String(inp && inp.value != null ? inp.value : '').replace(/^\s+|\s+$/g, '');
    var pin = String(pinEl && pinEl.value != null ? pinEl.value : '').replace(/\s+/g, '');
    if (!content) { boardSetMsg('boardCommentMsg', '댓글 내용을 입력해 주세요.', true); return Promise.resolve(null); }
    if (content.length > 300) { boardSetMsg('boardCommentMsg', '댓글은 300자 이내로 입력해 주세요.', true); return Promise.resolve(null); }
    if (boardContainsProfanity(content)) {
      boardSetMsg('boardCommentMsg', BOARD_PROFANITY_MSG, true);
      boardToast(BOARD_PROFANITY_MSG);
      return Promise.resolve(null);
    }
    if (!/^\d{4}$/.test(pin)) { boardSetMsg('boardCommentMsg', '삭제 비밀번호는 숫자 4자리로 입력해 주세요.', true); return Promise.resolve(null); }
    boardState.commentBusy = true;
    boardSetMsg('boardCommentMsg', '등록 중…', false);
    return boardApi('POST', 'board_comments', { post_id: Number(postId), nickname: boardAuthorValue(), content: content, pin_hash: sha256Hex(pin) }).then(function (data) {
      boardState.commentBusy = false;
      var row = (Array.isArray(data) && data[0]) ? data[0] : data;
      if (!row || !row.id) throw new Error('빈 응답');
      row.id = Number(row.id);
      row.post_id = Number(row.post_id || postId);
      var k = String(postId);
      if (!boardState.commentsByPost[k]) boardState.commentsByPost[k] = [];
      boardState.commentsByPost[k].push(row);
      if (post) post._comments = boardState.commentsByPost[k];
      renderBoard();
      boardToast('댓글을 등록했어요.');
      return row;
    }, function () {
      boardState.commentBusy = false;
      boardSetMsg('boardCommentMsg', '댓글을 등록하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.', true);
      return null;
    });
  }

  function likeBoardPost(id) {
    var postId = id != null ? id : boardState.detailId;
    var post = findBoardPost(postId);
    if (!post) return Promise.resolve(null);
    /* 📌 v2.0.9: 공지글에는 좋아요를 누를 수 없다 */
    if (boardIsNotice(post)) { boardSetMsg('boardDetailMsg', BOARD_NOTICE_LOCK_MSG, false); return Promise.resolve(null); }
    if (isBoardPostLiked(postId)) {
      boardSetMsg('boardDetailMsg', '이미 좋아요를 눌렀어요.', false);
      boardToast('이미 좋아요를 눌렀어요.');
      return Promise.resolve(null);
    }
    if (boardState.likeBusy) return Promise.resolve(null);
    boardState.likeBusy = true;
    var next = (Number(post.likes) || 0) + 1;
    return boardApi('PATCH', 'board_posts?id=eq.' + encodeURIComponent(String(postId)), { likes: next }).then(function (data) {
      boardState.likeBusy = false;
      var row = (Array.isArray(data) && data[0]) ? data[0] : data;
      post.likes = (row && row.likes != null) ? Number(row.likes) : next;
      markBoardPostLiked(postId);
      renderBoard();
      boardToast('👍 좋아요를 눌렀어요.');
      return post.likes;
    }, function () {
      boardState.likeBusy = false;
      boardSetMsg('boardDetailMsg', '좋아요를 누르지 못했어요. 다시 시도해 주세요.', true);
      return null;
    });
  }

  function boardAskDelete(type, id) {
    /* 📌 v2.0.9 · v2.1.3 (steering): 공지글 삭제는 관리자 계정(authIsAdminSession)만 · 공지사항 화면에서만 */
    if (type === 'post') {
      var delPost = findBoardPost(id);
      if (delPost && boardIsNotice(delPost)) {
        if (!authIsAdminSession()) {
          boardSetMsg('boardDetailMsg', BOARD_NOTICE_DELETE_LOCK_MSG, true);
          boardToast(BOARD_NOTICE_DELETE_LOCK_MSG);
          return Promise.resolve(null);
        }
        if (!boardIsNoticeMode()) {
          boardSetMsg('boardDetailMsg', '공지사항은 📌 공지사항 메뉴에서만 삭제할 수 있어요.', true);
          boardToast('공지사항은 📌 공지사항 메뉴에서만 삭제할 수 있어요.');
          return Promise.resolve(null);
        }
      }
    }
    if (authIsAdminSession()) {
      /* 🔐 v2.0.5: 관리자 계정으로 로그인 → 비밀번호를 묻지 않고 확인 대화상자만 거쳐 바로 삭제 */
      var label = (type === 'post') ? '게시글' : '댓글';
      return confirmDialog('관리자 권한으로 이 ' + label + '을(를) 바로 삭제할까요?', '삭제').then(function (ok) {
        if (!ok) return false;
        return boardDeleteTarget(type, id, true);
      });
    }
    if (isBoardAdminAuthorized()) {
      /* 관리자 인증된 상태: 비밀번호를 다시 묻지 않고 바로 삭제 */
      return boardDeleteTarget(type, id, true);
    }
    boardState.pinPrompt = { type: type, id: Number(id), error: '' };
    renderBoard();
    return Promise.resolve(null);
  }
  function boardCancelDelete() { boardState.pinPrompt = null; renderBoard(); }
  function boardUpdateDeleteMsg() {
    var el = document.getElementById('boardDeleteMsg');
    if (el && boardState.pinPrompt) { el.textContent = boardState.pinPrompt.error || ''; el.className = 'board-msg err'; }
  }
  function boardConfirmDelete() {
    var pr = boardState.pinPrompt;
    if (!pr) return Promise.resolve(false);
    var pinEl = document.getElementById('boardDeletePin');
    var pin = String(pinEl && pinEl.value != null ? pinEl.value : '').replace(/\s+/g, '');
    if (!/^\d{4}$/.test(pin)) { pr.error = '삭제 비밀번호 4자리 숫자를 입력해 주세요.'; boardUpdateDeleteMsg(); return Promise.resolve(false); }
    return boardDeleteTarget(pr.type, pr.id, false, pin);
  }
  function boardDeleteTarget(type, id, asAdmin, pin) {
    var pr = boardState.pinPrompt;
    var hash = pin != null ? sha256Hex(pin) : '';
    var target = (type === 'post') ? findBoardPost(id) : boardFindComment(id);
    if (!target) {
      if (pr) { pr.error = '대상을 찾을 수 없어요.'; boardUpdateDeleteMsg(); }
      return Promise.resolve(false);
    }
    /* 📌 v2.0.9 · v2.1.3: 공지글은 관리자 계정이 아니거나 공지사항 화면이 아니면 삭제 차단 (직접 호출 방어) */
    if (type === 'post' && boardIsNotice(target)) {
      if (!authIsAdminSession()) {
        if (pr) { pr.error = BOARD_NOTICE_DELETE_LOCK_MSG; boardUpdateDeleteMsg(); }
        else boardToast(BOARD_NOTICE_DELETE_LOCK_MSG);
        return Promise.resolve(false);
      }
      if (!boardIsNoticeMode()) {
        if (pr) { pr.error = '공지사항은 📌 공지사항 메뉴에서만 삭제할 수 있어요.'; boardUpdateDeleteMsg(); }
        else boardToast('공지사항은 📌 공지사항 메뉴에서만 삭제할 수 있어요.');
        return Promise.resolve(false);
      }
    }
    if (!asAdmin) {
      if (hash !== String(target.pin_hash || '').toLowerCase() && hash !== String(boardAdminHash()).toLowerCase()) {
        if (pr) { pr.error = '비밀번호가 일치하지 않아요.'; boardUpdateDeleteMsg(); }
        return Promise.resolve(false);
      }
    }
    if (type === 'post') {
      var pid = Number(id);
      return boardApi('DELETE', 'board_comments?post_id=eq.' + encodeURIComponent(String(pid)), null).then(function () {
        return boardApi('DELETE', 'board_posts?id=eq.' + encodeURIComponent(String(pid)), null);
      }).then(function () {
        boardState.posts = boardState.posts.filter(function (p) { return Number(p.id) !== pid; });
        delete boardState.commentsByPost[String(pid)];
        boardState.pinPrompt = null;
        boardState.detailId = null;
        boardState.view = 'list';
        renderBoard();
        boardToast(asAdmin ? '관리자 권한으로 글을 삭제했어요.' : '글을 삭제했어요.');
        return true;
      }, function () {
        if (pr) { pr.error = '삭제하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.'; boardUpdateDeleteMsg(); }
        else boardToast('삭제하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.');
        return false;
      });
    }
    var cid = Number(id);
    return boardApi('DELETE', 'board_comments?id=eq.' + encodeURIComponent(String(cid)), null).then(function () {
      var keys = Object.keys(boardState.commentsByPost);
      for (var k = 0; k < keys.length; k++) {
        var arr = boardState.commentsByPost[keys[k]] || [];
        for (var i = arr.length - 1; i >= 0; i--) if (Number(arr[i] && arr[i].id) === cid) arr.splice(i, 1);
      }
      if (boardState.detailId != null) {
        var p = findBoardPost(boardState.detailId);
        if (p) p._comments = boardState.commentsByPost[String(p.id)] || [];
      }
      boardState.pinPrompt = null;
      renderBoard();
      boardToast(asAdmin ? '관리자 권한으로 댓글을 삭제했어요.' : '댓글을 삭제했어요.');
      return true;
    }, function () {
      if (pr) { pr.error = '삭제하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.'; boardUpdateDeleteMsg(); }
      else boardToast('삭제하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.');
      return false;
    });
  }

  function onBoardTabsClick(e) {
    var t = e && e.target;
    var el = t && t.closest ? t.closest('[data-board-cat]') : null;
    if (!el) return;
    setBoardCat(el.getAttribute('data-board-cat') || '전체');
  }
  function onBoardBodyClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    var el;
    /* 🔗 v2.1.9: 수익인증 카드 종목명 → 종목 상세 이동 (게시글 열기·작성자 링크보다 먼저 처리) */
    if ((el = t.closest('[data-sl-code]'))) { onStockLinkClick(e); return; }
    /* 🐜 v2.0.6: 작성자 닉네임 탭 → 다른 개미 프로필 모달 (글 카드 클릭보다 먼저 처리) */
    if ((el = t.closest('[data-board-author]'))) {
      if (e.stopPropagation) e.stopPropagation();
      if (e.preventDefault) e.preventDefault();
      openOtherAntProfile({ nick: el.getAttribute('data-board-author') || '', level: el.getAttribute('data-board-author-lv') || '' });
      return;
    }
    if ((el = t.closest('#btnBoardProfitClear'))) { boardState.profitAttach = null; renderBoardProfitAttach(); return; }
    if ((el = t.closest('[data-board-profit]'))) { toggleBoardProfitAttach(el.getAttribute('data-board-profit') || ''); return; }
    /* 📷 v2.0.9: 사진 첨부 버튼 → 숨겨진 파일 입력 열기 · 사진 제거 · 상세 사진 크게 보기 */
    if ((el = t.closest('#btnBoardPhotoPick'))) {
      var photoInputEl = document.getElementById('boardPhotoInput');
      if (photoInputEl && photoInputEl.click) { try { photoInputEl.click(); } catch (e) {} }
      return;
    }
    if ((el = t.closest('#btnBoardPhotoClear'))) { removeBoardPhoto(); return; }
    if ((el = t.closest('[data-board-photo-open]'))) { openBoardDetailPhoto(); return; }
    if ((el = t.closest('[data-board-back]'))) { boardGoList(); return; }
    if ((el = t.closest('[data-board-post]'))) { openBoardDetail(el.getAttribute('data-board-post')); return; }
    if ((el = t.closest('#btnBoardRetry'))) { loadBoardPosts(true); return; }
    if ((el = t.closest('#btnBoardGoNick'))) { boardGoNickname(); return; }
    if ((el = t.closest('[data-board-wcat]'))) { setBoardWriteCat(el.getAttribute('data-board-wcat')); return; }
    if ((el = t.closest('#btnBoardSubmit'))) { submitBoardPost(); return; }
    if ((el = t.closest('#btnBoardCancel'))) { if (boardState.editingPostId != null) boardCancelEdit(); else boardGoList(); return; }
    if ((el = t.closest('[data-board-like]'))) { likeBoardPost(el.getAttribute('data-board-like')); return; }
    if ((el = t.closest('[data-board-edit-post]'))) { openBoardEditPost(el.getAttribute('data-board-edit-post')); return; }
    if ((el = t.closest('[data-board-del-post]'))) { boardAskDelete('post', el.getAttribute('data-board-del-post')); return; }
    if ((el = t.closest('[data-board-del-comment]'))) { boardAskDelete('comment', el.getAttribute('data-board-del-comment')); return; }
    if ((el = t.closest('#btnBoardDelConfirm'))) { boardConfirmDelete(); return; }
    if ((el = t.closest('#btnBoardDelCancel'))) { boardCancelDelete(); return; }
    if ((el = t.closest('#btnBoardCommentSubmit'))) { submitBoardComment(); return; }
  }
  function boardHandleBack() {
    if (boardState.photoViewerOpen) { closeBoardPhotoViewer(); return true; }
    if (!isBoardOpen()) return false;
    if (boardState.pinPrompt) { boardState.pinPrompt = null; renderBoard(); return true; }
    if (boardState.view === 'write' && boardState.editingPostId != null) { boardCancelEdit(); return true; }
    if (boardState.view !== 'list') { boardGoList(); return true; }
    closeBoard();
    return true;
  }

  /* ============================================================
   * 💬 v2.1.5: 실시간 채팅 (#chatModal)
   *  - Supabase board_posts 테이블 재사용 · category = '실시간채팅' (자유게시판·공지사항과 완전 분리)
   *    · 자유게시판/공지사항 조회는 category=neq.실시간채팅 + 클라이언트 필터(boardIsChatPost) 로 차단
   *  - 메시지: 내 메시지(오른쪽) / 다른 개미(왼쪽) 말풍선 · 닉네임 · Lv.N · 대표 칭호 · 작성자 탭 → 개미 프로필
   *  - 사진: 게시판과 같은 800px JPEG 0.72 압축 · content 에 [[IMG:...]] 마커 · 말풍선 사진 탭 → #boardPhotoViewer
   *  - 갱신: 채팅방 열림 → 2초마다 새 메시지(id > 마지막 id) 확인 · 닫힘 → 15초마다 안 읽은 개수 확인 (#drawerChatBadge)
   *  - 배지: localStorage stockchart.chat_last_seen_id.v1 · 99+ 처리
   *  - 삭제: 본인 메시지(pin_hash 소유 해시 또는 닉네임 일치) 또는 관리자(authIsAdminSession)
   *  - 엔터 전송 · 빈/공백 메시지 차단 · 비속어 필터는 게시판 규칙 재사용
   * ============================================================ */
  var BOARD_CHAT_CAT = '실시간채팅';
  var CHAT_LAST_SEEN_KEY = 'stockchart.chat_last_seen_id.v1';
  var CHAT_POLL_OPEN_MS = 2000;
  var CHAT_POLL_CLOSED_MS = 15000;
  var CHAT_FETCH_LIMIT = 50;
  var CHAT_MAX_LEN = 500;
  var CHAT_MAX_KEEP = 200;
  var CHAT_UNREAD_CAP = 99;
  var CHAT_OWNER_PREFIX = 'chat-owner:';
  var chatState = {
    open: false, status: 'idle', error: '', messages: [], loading: false, promise: null,
    sending: false, errorMsg: '', photoData: null, photoBusy: false, photoError: '', loadedAt: 0
  };
  var chatUnreadState = { count: 0, maxId: 0, lastSeenId: 0, loading: false, promise: null, loadedAt: 0 };
  var chatPollTimer = null;
  var chatClosedPollTimer = null;
  var chatToastTimer = null;

  function chatIsChatPost(p) { return String((p && p.category) || '') === BOARD_CHAT_CAT; }
  function chatToast(msg) {
    try { toast(msg); } catch (e) {}
    var el = document.getElementById('chatToast');
    if (el) {
      el.textContent = String(msg == null ? '' : msg);
      if (el.classList) el.classList.add('on');
      if (chatToastTimer) { try { clearTimeout(chatToastTimer); } catch (e2) {} }
      chatToastTimer = setTimeout(function () { if (el.classList) el.classList.remove('on'); }, 2200);
    }
  }
  function chatPhotoMsgEl(text, isErr) {
    chatState.errorMsg = text ? String(text) : '';
    var el = document.getElementById('chatMsg');
    if (el) { el.textContent = chatState.errorMsg; el.className = 'board-msg' + (isErr ? ' err' : (chatState.errorMsg ? ' ok' : '')); }
  }

  /* ---------- 안 읽은 새 채팅 배지 (#drawerChatBadge) ---------- */
  function chatLastSeenId() {
    var v = 0;
    try { v = Number(localStorage.getItem(CHAT_LAST_SEEN_KEY)); } catch (e) { v = 0; }
    if (!isFinite(v) || v < 0) v = 0;
    return Math.floor(v);
  }
  function chatSetLastSeenId(id) {
    var n = Number(id);
    if (!isFinite(n) || n <= 0) return chatLastSeenId();
    n = Math.floor(n);
    var cur = chatLastSeenId();
    if (n < cur) return cur;
    try { localStorage.setItem(CHAT_LAST_SEEN_KEY, String(n)); } catch (e) {}
    chatUnreadState.lastSeenId = n;
    return n;
  }
  function chatBadgeText(count) {
    var c = Math.floor(Number(count) || 0);
    if (c < 0) c = 0;
    return c > CHAT_UNREAD_CAP ? (CHAT_UNREAD_CAP + '+') : String(c);
  }
  function renderChatUnreadBadge(count) {
    var badge = document.getElementById('drawerChatBadge');
    var c = (typeof count === 'number' && isFinite(count)) ? Math.floor(count) : Math.floor(Number(chatUnreadState.count) || 0);
    if (c < 0) c = 0;
    chatUnreadState.count = c;
    if (!badge) return c;
    if (c > 0) {
      badge.textContent = chatBadgeText(c);
      if (badge.classList) badge.classList.remove('hidden');
      badge.hidden = false;
      if (badge.setAttribute) badge.setAttribute('aria-label', '안 읽은 새 채팅 ' + c + '개');
    } else {
      badge.textContent = '';
      if (badge.classList) badge.classList.add('hidden');
      badge.hidden = true;
      if (badge.setAttribute) badge.setAttribute('aria-label', '안 읽은 새 채팅 없음');
    }
    return c;
  }
  /* 조회 결과(행 목록: { id, category } 또는 id 목록)에서 안 읽은 채팅 개수 계산 (실시간채팅만) */
  function chatUnreadCountFromRows(rows) {
    var lastSeen = chatLastSeenId();
    var n = 0, maxId = 0;
    if (Array.isArray(rows)) {
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (r == null) continue;
        if (typeof r === 'object') {
          if (r.category != null && String(r.category) !== BOARD_CHAT_CAT) continue;   // 프록시가 전체 글을 돌려줘도 실시간채팅만
          var id = Number(r.id);
          if (!isFinite(id) || id <= 0) continue;
          if (id > maxId) maxId = id;
          if (id > lastSeen) n += 1;
        } else {
          var nid = Number(r);
          if (!isFinite(nid) || nid <= 0) continue;
          if (nid > maxId) maxId = nid;
          if (nid > lastSeen) n += 1;
        }
      }
    }
    return { count: n, maxId: maxId, lastSeen: lastSeen };
  }
  function refreshChatUnreadCount(force) {
    if (!authState.username) { renderChatUnreadBadge(0); return Promise.resolve(0); }
    if (chatUnreadState.loading && !force && chatUnreadState.promise) return chatUnreadState.promise;
    chatUnreadState.loading = true;
    var path = 'board_posts?select=id,category&category=eq.' + encodeURIComponent(BOARD_CHAT_CAT) + '&order=id.desc&limit=200';
    chatUnreadState.promise = boardApi('GET', path, null).then(function (rows) {
      chatUnreadState.loading = false;
      chatUnreadState.promise = null;
      var info = chatUnreadCountFromRows(Array.isArray(rows) ? rows : []);
      chatUnreadState.maxId = Math.max(Number(chatUnreadState.maxId) || 0, info.maxId);
      chatUnreadState.lastSeenId = chatLastSeenId();
      chatUnreadState.loadedAt = Date.now();
      if (chatState.open) {
        chatSetLastSeenId(info.maxId);
        renderChatUnreadBadge(0);
      } else {
        renderChatUnreadBadge(info.count);
      }
      return chatUnreadState.count;
    }, function () {
      chatUnreadState.loading = false;
      chatUnreadState.promise = null;
      renderChatUnreadBadge(chatUnreadState.count);
      return chatUnreadState.count;
    });
    return chatUnreadState.promise;
  }
  function markChatSeen() {
    var maxId = 0;
    for (var i = 0; i < chatState.messages.length; i++) {
      var id = Number(chatState.messages[i] && chatState.messages[i].id);
      if (isFinite(id) && id > maxId) maxId = id;
    }
    if ((Number(chatUnreadState.maxId) || 0) > maxId) maxId = Number(chatUnreadState.maxId) || 0;
    if (maxId > 0) chatSetLastSeenId(maxId);
    chatUnreadState.lastSeenId = chatLastSeenId();
    renderChatUnreadBadge(0);
    return chatUnreadState.lastSeenId;
  }

  /* ---------- 메시지 상태 · Supabase ---------- */
  function chatOwnerHash() {
    var who = String(authState.username || ('nick:' + getAntNickname()));
    return sha256Hex(CHAT_OWNER_PREFIX + who);
  }
  function chatIsMyMessage(m) {
    if (!m) return false;
    var h = String(m.pin_hash || '').toLowerCase();
    if (h) return h === chatOwnerHash();
    var a = boardParseAuthor(m.nickname);
    var myNick = getAntNickname();
    return !!(myNick && a.nick && a.nick === myNick);
  }
  function chatNormalizeRow(row) {
    var r = row || {};
    return {
      id: Number(r.id), category: String(r.category || BOARD_CHAT_CAT), title: String(r.title || ''),
      content: String(r.content || ''), nickname: String(r.nickname || ''), likes: Number(r.likes) || 0,
      pin_hash: String(r.pin_hash || ''), created_at: String(r.created_at || '')
    };
  }
  function chatSortMessages() {
    chatState.messages.sort(function (a, b) { return ((Number(a && a.id) || 0) - (Number(b && b.id) || 0)); });
    return chatState.messages;
  }
  function chatMaxId() {
    var max = 0;
    for (var i = 0; i < chatState.messages.length; i++) {
      var id = Number(chatState.messages[i] && chatState.messages[i].id);
      if (isFinite(id) && id > max) max = id;
    }
    return max;
  }
  function findChatMessage(id) {
    var n = Number(id);
    for (var i = 0; i < chatState.messages.length; i++) if (Number(chatState.messages[i].id) === n) return chatState.messages[i];
    return null;
  }
  function chatListPath(afterId) {
    var base = 'board_posts?select=*&category=eq.' + encodeURIComponent(BOARD_CHAT_CAT);
    if (afterId > 0) return base + '&id=gt.' + afterId + '&order=id.asc&limit=100';
    return base + '&order=id.desc&limit=' + CHAT_FETCH_LIMIT;
  }
  function loadChatMessages(force, silent) {
    var full = !!force || !chatState.messages.length;
    if (chatState.loading && !force && chatState.promise) return chatState.promise;
    chatState.loading = true;
    var afterId = full ? 0 : chatMaxId();
    if (full && !silent) {
      chatState.status = chatState.messages.length ? chatState.status : 'loading';
      chatState.error = '';
      renderChat();
    }
    var path = chatListPath(afterId);
    chatState.promise = boardApi('GET', path, null).then(function (rows) {
      chatState.loading = false;
      chatState.promise = null;
      var list = Array.isArray(rows) ? rows : [];
      var incoming = [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!r || !chatIsChatPost(r)) continue;   // 프록시가 전체 글을 돌려줘도 실시간채팅만
        var n = chatNormalizeRow(r);
        if (!isFinite(n.id) || n.id <= 0) continue;
        if (afterId > 0 && n.id <= afterId) continue;
        incoming.push(n);
      }
      if (full) {
        incoming.sort(function (a, b) { return a.id - b.id; });
        chatState.messages = incoming;
      } else if (incoming.length) {
        var byId = {};
        for (var k = 0; k < chatState.messages.length; k++) byId[String(chatState.messages[k].id)] = chatState.messages[k];
        for (var j = 0; j < incoming.length; j++) byId[String(incoming[j].id)] = incoming[j];
        var merged = [];
        for (var kk in byId) if (Object.prototype.hasOwnProperty.call(byId, kk)) merged.push(byId[kk]);
        merged.sort(function (a, b) { return a.id - b.id; });
        if (merged.length > CHAT_MAX_KEEP) merged = merged.slice(merged.length - CHAT_MAX_KEEP);
        chatState.messages = merged;
      }
      chatState.status = 'ready';
      chatState.error = '';
      chatState.loadedAt = Date.now();
      if (chatState.open) {
        markChatSeen();
        if (full || incoming.length) renderChat();
      }
      return chatState.messages.slice();
    }, function () {
      chatState.loading = false;
      chatState.promise = null;
      if (full && !chatState.messages.length) {
        chatState.status = 'error';
        chatState.error = '채팅을 불러오지 못했어요. 네트워크 연결을 확인해 주세요.';
      }
      if (chatState.open) renderChat();
      return null;
    });
    return chatState.promise;
  }

  /* ---------- 렌더 ---------- */
  function boardChatTimeText(iso) {
    var t = Date.parse(String(iso || ''));
    if (!isFinite(t)) return '';
    var d = new Date(t);
    return boardPad2(d.getHours()) + ':' + boardPad2(d.getMinutes());
  }
  function boardChatDayKey(iso) {
    var t = Date.parse(String(iso || ''));
    if (!isFinite(t)) return '';
    var d = new Date(t);
    return d.getFullYear() + '-' + boardPad2(d.getMonth() + 1) + '-' + boardPad2(d.getDate());
  }
  function boardChatDayLabel(iso) {
    var t = Date.parse(String(iso || ''));
    if (!isFinite(t)) return '';
    var d = new Date(t);
    var wd = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return d.getFullYear() + '.' + boardPad2(d.getMonth() + 1) + '.' + boardPad2(d.getDate()) + ' (' + wd + ')';
  }
  function chatMessageHtml(m) {
    var a = boardParseAuthor(m.nickname);
    var mine = chatIsMyMessage(m);
    var parsed = boardParseContent(m.content || '');
    var hasText = !!parsed.text;
    var img = parsed.image ? ('<img class="chat-bubble-img' + (hasText ? '' : ' no-text') + '" src="' + esc(parsed.image) + '" alt="채팅 사진 (탭하면 크게 보기)" data-chat-photo="' + esc(String(m.id)) + '">') : '';
    var textHtml = hasText ? ('<span class="chat-bubble-text">' + esc(parsed.text) + '</span>') : '';
    var canDel = mine || authIsAdminSession();
    var authorInner = '<b class="chat-msg-nick">' + esc(a.nick || '개미') + '</b>' +
      (a.level ? '<span class="board-lv">' + esc(a.level) + '</span>' : '') +
      boardTitleBadgeHtml(a.title) + boardAuthorBadgeHtml(a.nick);
    var authorHtml = '<span class="chat-msg-author board-author-link" role="button" tabindex="0" data-chat-author="' + esc(a.nick || '개미') + '" data-chat-author-lv="' + esc(a.level || '') + '">' + authorInner + '</span>';
    return '<div class="chat-msg ' + (mine ? 'mine' : 'other') + '" data-chat-msg="' + esc(String(m.id)) + '">' +
      '<div class="chat-msg-head">' + authorHtml +
        '<span class="chat-msg-time">' + esc(boardChatTimeText(m.created_at)) + '</span>' +
        (canDel ? '<button type="button" class="chat-msg-del" data-chat-del="' + esc(String(m.id)) + '">삭제</button>' : '') +
      '</div>' +
      '<div class="chat-bubble">' + img + textHtml + '</div>' +
    '</div>';
  }
  function chatBodyHtml() {
    if ((chatState.status === 'loading' || chatState.status === 'idle') && !chatState.messages.length) {
      return '<div class="chat-state" id="chatStateLoading">채팅을 불러오는 중…</div>';
    }
    if (chatState.status === 'error' && !chatState.messages.length) {
      return '<div class="chat-state chat-state-error" id="chatStateError">' +
        '<div class="chat-state-title">채팅을 불러오지 못했어요</div>' +
        '<div class="chat-state-sub">' + esc(chatState.error || '네트워크 연결을 확인해 주세요.') + '</div>' +
        '<button type="button" class="chat-retry-btn" id="btnChatRetry">↻ 다시 시도</button>' +
      '</div>';
    }
    if (!chatState.messages.length) {
      return '<div class="chat-state" id="chatStateEmpty">' +
        '<div class="chat-state-title">아직 채팅 메시지가 없어요</div>' +
        '<div class="chat-state-sub">첫 메시지를 남겨 보세요!</div>' +
      '</div>';
    }
    var out = '';
    var prevDay = '';
    var list = chatSortMessages();
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var day = boardChatDayKey(m.created_at);
      if (day && day !== prevDay) {
        out += '<div class="chat-day" data-chat-day="' + esc(day) + '">' + esc(boardChatDayLabel(m.created_at)) + '</div>';
        prevDay = day;
      }
      out += chatMessageHtml(m);
    }
    return out;
  }
  function chatPhotoPreviewHtml() {
    var photo = boardSafeImageDataUrl(chatState.photoData || '');
    if (!photo) return '';
    return '<div class="chat-photo-preview" id="chatPhotoPreview">' +
      '<img class="chat-photo-thumb" src="' + esc(photo) + '" alt="보낼 사진 미리보기">' +
      '<button type="button" class="chat-photo-clear" id="btnChatPhotoClear">✕ 사진 제거</button>' +
    '</div>';
  }
  function renderChatPhotoAttach() {
    var wrap = document.getElementById('chatPhotoWrap');
    if (!wrap) return false;
    wrap.innerHTML = chatPhotoPreviewHtml();
    return true;
  }
  function renderChatComposerState() {
    var sendBtn = document.getElementById('chatSendBtn');
    if (sendBtn) { sendBtn.disabled = !!chatState.sending; sendBtn.textContent = chatState.sending ? '전송 중…' : '전송'; }
    var pic = document.getElementById('btnChatPhotoPick');
    if (pic) { pic.disabled = !!chatState.photoBusy; pic.textContent = chatState.photoBusy ? '⏳' : '📷'; }
  }
  function chatIsAtBottom(el) {
    if (!el) return true;
    if (typeof el.scrollHeight !== 'number' || typeof el.clientHeight !== 'number') return true;
    return (el.scrollHeight - (Number(el.scrollTop) || 0) - el.clientHeight) < 80;
  }
  function renderChat() {
    var body = document.getElementById('chatBody');
    if (!body) return;
    var atBottom = chatIsAtBottom(body);
    body.innerHTML = chatBodyHtml();
    if (atBottom) { try { body.scrollTop = body.scrollHeight || 0; } catch (e) {} }
    renderChatPhotoAttach();
    renderChatComposerState();
  }

  /* ---------- 사진 ---------- */
  function handleChatPhotoFile(file) {
    if (!file) { chatState.photoBusy = false; chatState.photoError = ''; renderChatPhotoAttach(); renderChatComposerState(); return Promise.resolve(null); }
    var type = String((file && file.type) || '').toLowerCase();
    var name = String((file && file.name) || '');
    var size = Number(file && file.size) || 0;
    if ((type && type.indexOf('image/') !== 0) || (!type && !/\.(jpe?g|png|webp|gif)$/i.test(name))) {
      chatState.photoBusy = false; chatState.photoError = BOARD_IMG_ERR_TYPE;
      chatPhotoMsgEl(BOARD_IMG_ERR_TYPE, true); renderChatPhotoAttach(); renderChatComposerState();
      return Promise.resolve(null);
    }
    if (size > BOARD_IMG_MAX_INPUT_BYTES) {
      chatState.photoBusy = false; chatState.photoError = BOARD_IMG_ERR_SIZE;
      chatPhotoMsgEl(BOARD_IMG_ERR_SIZE, true); renderChatPhotoAttach(); renderChatComposerState();
      return Promise.resolve(null);
    }
    chatState.photoBusy = true; chatState.photoError = '';
    chatPhotoMsgEl('사진을 압축하는 중…', false);
    renderChatComposerState();
    return boardCompressImageFile(file).then(function (dataUrl) {
      var safe = boardSafeImageDataUrl(dataUrl);
      chatState.photoBusy = false;
      if (!safe) { chatState.photoError = BOARD_IMG_ERR_FAIL; chatPhotoMsgEl(BOARD_IMG_ERR_FAIL, true); renderChatComposerState(); return null; }
      chatState.photoData = safe; chatState.photoError = '';
      chatPhotoMsgEl('', false);
      renderChatPhotoAttach(); renderChatComposerState();
      return safe;
    }, function (err) {
      chatState.photoBusy = false;
      chatState.photoError = (err && err.message) ? String(err.message) : BOARD_IMG_ERR_FAIL;
      chatPhotoMsgEl(chatState.photoError, true); renderChatComposerState();
      return null;
    });
  }
  function removeChatPhoto() {
    chatState.photoData = null; chatState.photoBusy = false; chatState.photoError = '';
    chatPhotoMsgEl('', false);
    renderChatPhotoAttach(); renderChatComposerState();
    return true;
  }
  function onChatPhotoChange(e) {
    var t = e && e.target;
    if (!t || t.id !== 'chatPhotoInput') return;
    var files = t.files;
    handleChatPhotoFile((files && files.length) ? files[0] : null);
  }
  function openChatPhoto(id) {
    var m = findChatMessage(id);
    if (!m) return false;
    var parsed = boardParseContent(m.content || '');
    if (!parsed.image) return false;
    return openBoardPhotoViewer(parsed.image);
  }

  /* ---------- 전송 · 삭제 ---------- */
  function submitChatMessage() {
    if (chatState.sending) return Promise.resolve(null);
    var nick = getAntNickname();
    if (!nick) { chatPhotoMsgEl('내 개미 정보에서 닉네임을 먼저 정해 주세요!', true); return Promise.resolve(null); }
    var inp = document.getElementById('chatInput');
    var text = String(inp && inp.value != null ? inp.value : '').replace(/^\s+|\s+$/g, '');
    var photo = boardSafeImageDataUrl(chatState.photoData || '');
    if (!text && !photo) { chatPhotoMsgEl('메시지를 입력해 주세요.', true); return Promise.resolve(null); }
    if (text.length > CHAT_MAX_LEN) { chatPhotoMsgEl('메시지는 ' + CHAT_MAX_LEN + '자 이내로 입력해 주세요.', true); return Promise.resolve(null); }
    if (boardContainsProfanity(text)) {
      chatPhotoMsgEl(BOARD_PROFANITY_MSG, true);
      chatToast(BOARD_PROFANITY_MSG);
      return Promise.resolve(null);
    }
    if (chatState.photoBusy) { chatPhotoMsgEl('사진을 압축하는 중이에요. 잠시 후 다시 눌러 주세요.', true); return Promise.resolve(null); }
    var imgMarker = photo ? boardImageMarker(photo) : '';
    var storedContent = imgMarker ? (text ? (imgMarker + '\n' + text) : imgMarker) : text;
    var title = text ? text.replace(/\s+/g, ' ').slice(0, 60) : '📷 사진';
    var payload = { nickname: boardAuthorValue(), category: BOARD_CHAT_CAT, title: title, content: storedContent, likes: 0, pin_hash: chatOwnerHash() };
    chatState.sending = true;
    chatPhotoMsgEl('전송 중…', false);
    renderChatComposerState();
    return boardApi('POST', 'board_posts', payload).then(function (data) {
      chatState.sending = false;
      var row = (Array.isArray(data) && data[0]) ? data[0] : data;
      if (!row || !row.id) {
        chatPhotoMsgEl('메시지를 보내지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.', true);
        renderChatComposerState();
        return null;
      }
      var msg = chatNormalizeRow(row);
      var exists = false;
      for (var i = 0; i < chatState.messages.length; i++) if (Number(chatState.messages[i].id) === Number(msg.id)) { exists = true; break; }
      if (!exists) chatState.messages.push(msg);
      chatSortMessages();
      if (inp) inp.value = '';
      chatState.photoData = null; chatState.photoBusy = false; chatState.photoError = '';
      chatUnreadState.maxId = Math.max(Number(chatUnreadState.maxId) || 0, Number(msg.id) || 0);
      markChatSeen();
      chatPhotoMsgEl('', false);
      renderChatPhotoAttach();
      renderChatComposerState();
      renderChat();
      chatToast('메시지를 보냈어요.');
      try { if (inp && inp.focus) inp.focus(); } catch (e) {}
      return msg;
    }, function () {
      chatState.sending = false;
      chatPhotoMsgEl('메시지를 보내지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.', true);
      renderChatComposerState();
      return null;
    });
  }
  function chatDeleteMessage(id) {
    var m = findChatMessage(id);
    if (!m) return Promise.resolve(false);
    if (!chatIsMyMessage(m) && !authIsAdminSession()) {
      chatToast('본인 메시지 또는 관리자만 삭제할 수 있어요.');
      return Promise.resolve(false);
    }
    var mid = Number(m.id);
    return boardApi('DELETE', 'board_posts?id=eq.' + encodeURIComponent(String(mid)), null).then(function () {
      chatState.messages = chatState.messages.filter(function (x) { return Number(x.id) !== mid; });
      if (chatState.open) renderChat();
      chatToast('메시지를 삭제했어요.');
      return true;
    }, function () {
      chatToast('메시지를 삭제하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.');
      return false;
    });
  }
  function chatAskDelete(id) {
    var m = findChatMessage(id);
    if (!m) return Promise.resolve(false);
    var mine = chatIsMyMessage(m);
    var admin = authIsAdminSession();
    if (!mine && !admin) {
      chatToast('본인 메시지 또는 관리자만 삭제할 수 있어요.');
      return Promise.resolve(false);
    }
    var label = (admin && !mine) ? '관리자 권한으로 이 메시지를 삭제할까요?' : '이 메시지를 삭제할까요?';
    return confirmDialog(label, '삭제').then(function (ok) { if (!ok) return false; return chatDeleteMessage(id); });
  }

  /* ---------- 열기 · 닫기 · 폴링 ---------- */
  function chatStartOpenPolling() {
    chatStopOpenPolling();
    if (typeof setInterval !== 'function') return null;
    try { chatPollTimer = setInterval(function () { if (chatState.open) loadChatMessages(false, true); }, CHAT_POLL_OPEN_MS); } catch (e) { chatPollTimer = null; }
    return chatPollTimer;
  }
  function chatStopOpenPolling() {
    if (chatPollTimer) { try { if (typeof clearInterval === 'function') clearInterval(chatPollTimer); } catch (e) {} chatPollTimer = null; }
  }
  function chatStartClosedPolling() {
    chatStopClosedPolling();
    if (typeof setInterval !== 'function') return null;
    try { chatClosedPollTimer = setInterval(function () { if (!chatState.open && authState.username) refreshChatUnreadCount(false); }, CHAT_POLL_CLOSED_MS); } catch (e) { chatClosedPollTimer = null; }
    return chatClosedPollTimer;
  }
  function chatStopClosedPolling() {
    if (chatClosedPollTimer) { try { if (typeof clearInterval === 'function') clearInterval(chatClosedPollTimer); } catch (e) {} chatClosedPollTimer = null; }
  }
  function openChat() {
    boardCloseDrawerSafe();
    if (boardState.open) closeBoard();
    closeBoardPhotoViewer();
    chatState.open = true;
    chatState.status = 'loading';
    chatState.error = '';
    chatState.errorMsg = '';
    chatState.photoData = null; chatState.photoBusy = false; chatState.photoError = '';
    chatState.messages = [];
    chatState.loading = false; chatState.promise = null;
    var inp = document.getElementById('chatInput'); if (inp) inp.value = '';
    var modal = document.getElementById('chatModal');
    if (modal) boardShowModal(modal);
    markChatSeen();   // 채팅방을 열면 즉시 읽음 처리(배지 0)
    renderChat();
    chatStartOpenPolling();
    chatStopClosedPolling();
    return loadChatMessages(true);
  }
  function closeChat() {
    chatState.open = false;
    chatState.photoData = null; chatState.photoBusy = false; chatState.photoError = '';
    closeBoardPhotoViewer();
    var modal = document.getElementById('chatModal');
    if (modal) boardHideModal(modal);
    chatStopOpenPolling();
    chatStartClosedPolling();
    return true;
  }
  function isChatOpen() {
    if (!chatState.open) return false;
    var modal = document.getElementById('chatModal');
    if (!modal) return chatState.open;
    return boardModalShown(modal);
  }
  function chatHandleBack() {
    if (boardState.photoViewerOpen) { closeBoardPhotoViewer(); return true; }
    if (!isChatOpen()) return false;
    closeChat();
    return true;
  }
  function onChatBodyClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    var el;
    if ((el = t.closest('[data-chat-author]'))) {
      if (e.stopPropagation) e.stopPropagation();
      if (e.preventDefault) e.preventDefault();
      openOtherAntProfile({ nick: el.getAttribute('data-chat-author') || '', level: el.getAttribute('data-chat-author-lv') || '' });
      return;
    }
    if ((el = t.closest('[data-chat-photo]'))) { openChatPhoto(el.getAttribute('data-chat-photo')); return; }
    if ((el = t.closest('[data-chat-del]'))) { chatAskDelete(el.getAttribute('data-chat-del')); return; }
    if ((el = t.closest('#btnChatRetry'))) { loadChatMessages(true); return; }
  }
  function onChatComposerClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnChatPhotoPick')) {
      var pi = document.getElementById('chatPhotoInput');
      if (pi && pi.click) { try { pi.click(); } catch (e2) {} }
      return;
    }
    if (t.closest('#btnChatPhotoClear')) { removeChatPhoto(); return; }
    if (t.closest('#chatSendBtn')) { submitChatMessage(); return; }
  }

  /* ============================================================
   * 🏆 v2.0.6: 모의투자 수익률 랭킹 (명예의 전당 · #rankModal)
   *  - gaemigul_users.app_data 를 모두 불러와 banned !== true · paper.principal > 0 인 유저만
   *  - 수익률(%) = (총자산 - 원금) / 원금 * 100 → 상위 TOP 10 (동률 시 총자산 → 매도 횟수 순)
   *  - 랭킹 행 탭 → 🐜 다른 개미 프로필 모달
   * ============================================================ */
  function computeAntStatsForData(d) {
    var ad = (d && typeof d === 'object') ? d : {};
    var pd = (ad.paper && typeof ad.paper === 'object') ? ad.paper : {};
    var holdings = Array.isArray(pd.holdings) ? pd.holdings : [];
    var rawHist = Array.isArray(ad.paperHistory) ? ad.paperHistory : [];
    var buyCount = 0, sellCount = 0, winCount = 0, loseCount = 0, flatCount = 0, realized = 0;
    var sellRecords = [], buyRecords = [], usBuyCount = 0, reservedFillCount = 0, maxSingleSellPct = 0;
    for (var i = 0; i < rawHist.length; i++) {
      var r = rawHist[i];
      if (!r || typeof r !== 'object') continue;
      if (r.side !== 'buy' && r.side !== 'sell') continue;
      if (r.reserved) reservedFillCount += 1;
      if (r.side === 'sell') {
        var p = paperRecordRealizedPnl(r);
        sellCount += 1;
        var sroi2 = paperSellRecordRoiPct(r, p);
        if (sroi2 != null && isFinite(sroi2) && sroi2 > maxSingleSellPct) maxSingleSellPct = sroi2;
        if (p != null) { realized += p; if (p > 0) winCount++; else if (p < 0) loseCount++; else flatCount++; }
        var sm = String(r.market || '').toLowerCase();
        sellRecords.push({ ts: Number(r.ts) || 0, idx: i, pnl: p, market: (sm === 'us' || sm === 'usa' || r.ccy === 'USD') ? 'us' : 'kr', code: r.code, reserved: !!r.reserved });
      } else {
        var bm = String(r.market || '').toLowerCase();
        if (bm === 'us' || bm === 'usa' || r.ccy === 'USD') usBuyCount += 1;
        buyCount += 1;
        buyRecords.push({ ts: Number(r.ts) || 0, idx: i, code: r.code, market: r.market });
      }
    }
    if (!usBuyCount) {
      for (var h1 = 0; h1 < holdings.length; h1++) {
        var hd = holdings[h1];
        if (hd && (String(hd.ccy || '').toUpperCase() === 'USD' || String(hd.market || '').toUpperCase() === 'US')) { usBuyCount = 1; break; }
      }
    }
    sellRecords.sort(function (a, b) { return (a.ts - b.ts) || (a.idx - b.idx); });
    var streak = 0, bestStreak = 0, usProfit = false, cutLoss = false, reservedFill = false;
    var dayPnl = {};
    for (var j = 0; j < sellRecords.length; j++) {
      var sr = sellRecords[j];
      if (sr.pnl != null && sr.pnl > 0) {
        streak += 1;
        if (streak > bestStreak) bestStreak = streak;
        if (sr.market === 'us') usProfit = true;
      } else if (sr.pnl != null && sr.pnl < 0) {
        streak = 0; cutLoss = true;
      } else {
        streak = 0;
      }
      if (sr.reserved) reservedFill = true;
      if (sr.pnl != null && sr.pnl !== 0 && sr.ts > 0) {
        var dd = new Date(sr.ts);
        var dk = dd.getFullYear() + '-' + (dd.getMonth() + 1) + '-' + dd.getDate();
        dayPnl[dk] = (dayPnl[dk] || 0) + sr.pnl;
      }
    }
    var profitDays = 0;
    for (var k0 in dayPnl) if (Object.prototype.hasOwnProperty.call(dayPnl, k0) && dayPnl[k0] > 0) profitDays += 1;
    buyRecords.sort(function (a, b) { return (a.ts - b.ts) || (a.idx - b.idx); });
    var seen = {}, repeatBuys = 0;
    for (var b2 = 0; b2 < buyRecords.length; b2++) {
      var cc = String(buyRecords[b2].code || '').toUpperCase();
      if (seen[cc]) repeatBuys += 1;
      seen[cc] = true;
    }
    var totalAsset = NaN;
    var snap = ad.rankSnapshot;
    if (snap && typeof snap === 'object' && snap.totalAsset != null && isFinite(Number(snap.totalAsset))) totalAsset = Number(snap.totalAsset);
    if (!isFinite(totalAsset)) {
      var cash = Number(pd.cash) || 0;
      var hv = 0;
      for (var h3 = 0; h3 < holdings.length; h3++) {
        var hh = holdings[h3];
        if (!hh) continue;
        var qty = Number(hh.qty) || 0;
        var avg = (hh.avg != null) ? Number(hh.avg) : Number(hh.avgPrice);
        var rate = String(hh.ccy || '').toUpperCase() === 'USD' ? (Number(fxCache.rate) || 1) : 1;
        if (isFinite(avg) && isFinite(qty)) hv += avg * qty * rate;
      }
      totalAsset = cash + hv;
    }
    var decided = winCount + loseCount;
    return {
      buyCount: buyCount, sellCount: sellCount, tradeCount: buyCount + sellCount, realized: realized, realizedPnl: realized,
      maxSingleSellPct: maxSingleSellPct, maxWinStreak: bestStreak,
      winCount: winCount, loseCount: loseCount, flatCount: flatCount,
      winRate: decided > 0 ? (winCount / decided * 100) : 0, totalAsset: totalAsset, holdingsCount: holdings.length,
      cash: Number(pd.cash) || 0, bestStreak: bestStreak, usProfit: usProfit, cutLoss: cutLoss,
      reservedFill: reservedFill, reservedFillCount: reservedFillCount, usBuyCount: usBuyCount,
      profitDays: profitDays, repeatBuys: repeatBuys,
      firstBuy: buyRecords.length > 0 || holdings.length > 0,
      principal: Number(pd.principal) || 0
    };
  }

  function computeAntProfileForData(d) {
    var st = computeAntStatsForData(d);
    var current = ANT_RANKS[0];
    for (var i = 0; i < ANT_RANKS.length; i++) if (antRankAchieved(ANT_RANKS[i], st)) current = ANT_RANKS[i];
    var badges = ANT_BADGES.map(function (b) {
      var ok = false;
      try { ok = !!b.test(st); } catch (e) { ok = false; }
      return { id: b.id, emoji: b.emoji, name: b.name, desc: b.desc, achieved: ok };
    });
    var achievedCount = 0;
    for (var bi = 0; bi < badges.length; bi++) if (badges[bi].achieved) achievedCount++;
    return {
      stats: st, rank: current, badges: badges, achievedCount: achievedCount, totalBadges: badges.length,
      rankText: 'Lv.' + current.level + ' ' + current.name, levelText: 'Lv.' + current.level
    };
  }

  function boardIsAdminUserRow(u) {
    if (!u) return false;
    if (String(u.username || '') === AUTH_ADMIN_USERNAME) return true;
    return !!(u.app_data && u.app_data.isAdmin === true);
  }

  /* gaemigul_users 한 행 → 랭킹 후보 (자격 없으면 null) */
  function boardRankEntryFromUser(u) {
    if (!u) return null;
    var d = (u.app_data && typeof u.app_data === 'object') ? u.app_data : {};
    if (d.banned === true) return null;
    var pd = (d.paper && typeof d.paper === 'object') ? d.paper : null;
    var principal = pd ? Number(pd.principal) : NaN;
    if (!pd || !isFinite(principal) || principal <= 0) return null;
    var prof = computeAntProfileForData(d);
    var st = prof.stats;
    var totalAsset = Number(st.totalAsset);
    if (!isFinite(totalAsset)) totalAsset = 0;
    var pct = (totalAsset - principal) / principal * 100;
    // 🏆 v2.0.8: 수익률이 마이너스(pct < 0)인 회원은 랭킹에서 제외 — principal > 0 이고 pct >= 0 인 회원만
    if (!(pct >= 0)) return null;
    return {
      username: String(u.username || ''),
      nick: boardTrimNick(d.antNickname || '') || '익명개미',
      title: antTitleIsValid(d.antTitle) ? String(d.antTitle).replace(/\s+/g, ' ').trim() : '',   // 🎖️ v2.0.9: 대표 칭호
      isAdmin: boardIsAdminUserRow(u),
      isMe: !!(authState.username && String(u.username || '') === authState.username),
      pct: pct, totalAsset: totalAsset, principal: principal, sellCount: st.sellCount,
      levelText: prof.levelText, rankName: prof.rank.name,
      achievedCount: prof.achievedCount, totalBadges: prof.totalBadges,
      userRow: u
    };
  }

  function boardBuildRanking(rows) {
    var list = [];
    var arr = Array.isArray(rows) ? rows : [];
    for (var i = 0; i < arr.length; i++) {
      var e = boardRankEntryFromUser(arr[i]);
      if (e) list.push(e);
    }
    list.sort(function (a, b) {
      if (b.pct !== a.pct) return b.pct - a.pct;
      if (b.totalAsset !== a.totalAsset) return b.totalAsset - a.totalAsset;
      if (b.sellCount !== a.sellCount) return b.sellCount - a.sellCount;
      return String(a.username).localeCompare(String(b.username));
    });
    var top = list.slice(0, 10);
    for (var k = 0; k < top.length; k++) top[k].rank = k + 1;
    return top;
  }

  function boardRankRowHtml(e) {
    var idx = (Number(e.rank) || 1) - 1;
    var medal = idx === 0 ? '🥇' : (idx === 1 ? '🥈' : (idx === 2 ? '🥉' : String(idx + 1)));
    var medalCls = idx < 3 ? 'rank-medal' : 'rank-medal num';
    var dir = e.pct > 0 ? 'up' : (e.pct < 0 ? 'down' : 'flat');
    var pctText = (e.pct > 0 ? '+' : '') + e.pct.toFixed(1) + '%';
    return '<button type="button" class="rank-row' + (e.isMe ? ' me' : '') + '" data-rank-username="' + esc(e.username) + '">' +
      '<span class="' + medalCls + '" data-rank-medal="' + (idx + 1) + '">' + medal + '</span>' +
      '<span class="rank-main">' +
        '<span class="rank-nick-row"><span class="rank-nick">' + esc(e.nick) + '</span>' +
          boardTitleBadgeHtml(e.title) +
          (e.isMe ? '<span class="rank-me-tag">나</span>' : '') +
          (e.isAdmin ? '<span class="board-admin-badge">👑 관리자</span>' : '') + '</span>' +
        '<span class="rank-sub"><span class="board-lv">' + esc(e.levelText || 'Lv.1') + '</span>' +
          '<span class="rank-rankname">' + esc(e.rankName || '') + '</span></span>' +
      '</span>' +
      '<span class="rank-pct ' + dir + '">' + esc(pctText) + '</span>' +
    '</button>';
  }

  function renderRanking() {
    var body = document.getElementById('rankBody');
    if (!body) return;
    if (rankState.loading && !(rankState.entries && rankState.entries.length)) {
      body.innerHTML = '<div class="board-state" id="rankStateLoading">수익률 랭킹을 불러오는 중…</div>';
      return;
    }
    if (rankState.error && !(rankState.entries && rankState.entries.length)) {
      body.innerHTML = '<div class="board-state board-state-error" id="rankStateError">' +
        '<div class="board-state-title">수익률 랭킹을 불러오지 못했어요</div>' +
        '<div class="board-state-sub">' + esc(rankState.error) + '</div>' +
        '<button type="button" class="board-retry-btn" id="btnRankRetry">↻ 다시 시도</button>' +
      '</div>';
      return;
    }
    if (!rankState.entries.length) {
      body.innerHTML = '<div class="board-state" id="rankStateEmpty">' +
        '<div class="board-state-title">아직 랭킹에 오른 개미가 없어요</div>' +
        '<div class="board-state-sub">모의투자를 시작하면 수익률 TOP 10에 도전할 수 있어요!</div>' +
      '</div>';
      return;
    }
    var rowsHtml = rankState.entries.map(boardRankRowHtml).join('');
    body.innerHTML = '<div class="rank-intro" id="rankIntro">수익률 = (총자산 − 원금) ÷ 원금 × 100 · 상위 TOP 10 · 행을 누르면 개미 프로필을 볼 수 있어요.</div>' +
      rowsHtml + (rankState.error ? '<div class="board-msg err">' + esc(rankState.error) + '</div>' : '');
  }

  function loadRanking() {
    if (rankState.loading && rankState.promise) return rankState.promise;
    rankState.loading = true;
    rankState.error = '';
    if (rankState.open) renderRanking();
    rankState.promise = boardApi('GET', 'gaemigul_users?select=username,app_data,updated_at&order=updated_at.desc&limit=1000', null).then(function (data) {
      rankState.loading = false;
      rankState.promise = null;
      rankState.entries = boardBuildRanking(data);
      rankState.loadedAt = Date.now();
      renderRanking();
      return rankState.entries;
    }, function () {
      rankState.loading = false;
      rankState.promise = null;
      rankState.error = '수익률 랭킹을 불러오지 못했어요. 네트워크 연결을 확인해 주세요.';
      renderRanking();
      return null;
    });
    return rankState.promise;
  }

  function openRanking() {
    closeDrawer();
    rankState.open = true;
    var modal = document.getElementById('rankModal');
    if (modal) modal.classList.remove('hidden');
    renderRanking();
    return loadRanking();
  }
  function closeRanking() {
    rankState.open = false;
    var modal = document.getElementById('rankModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }
  function isRankOpen() {
    var modal = document.getElementById('rankModal');
    return !!(rankState.open && modal && !modal.classList.contains('hidden'));
  }
  function boardToastRank(msg) {
    var el = document.getElementById('rankToast');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.add('on');
    try { setTimeout(function () { el.classList.remove('on'); }, 2200); } catch (e) {}
  }
  function onRankBodyClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnRankRetry')) { loadRanking(); return; }
    var row = t.closest('[data-rank-username]');
    if (row) {
      var un = row.getAttribute('data-rank-username') || '';
      var entry = null;
      for (var i = 0; i < rankState.entries.length; i++) if (rankState.entries[i].username === un) { entry = rankState.entries[i]; break; }
      if (entry) openOtherAntProfile({ user: entry.userRow, entry: entry });
    }
  }

  /* ============================================================
   * ⚔️ v2.0.9: 주간 모의투자 리그 (#weeklyLeagueModal) — 드로어 `💬 자유게시판` 바로 밑 별도 버튼
   *  - 이번 주 월요일 00:00 KST ~ 현재, app_data.paperHistory 의 이번 주 매도 거래만 집계
   *  - weeklyPnl = Σ 손익 · weeklyCost = Σ (qty × 평단) · weeklyPct = weeklyPnl / weeklyCost × 100
   *  - 이번 주 실현손익 0원 이상(주간 매도 기록 있는) 회원만 · weeklyPct DESC → weeklyPnl → 매도 횟수 순 TOP 10
   * ============================================================ */
  var weeklyLeagueState = { open: false, loading: false, error: '', entries: [], loadedAt: 0, promise: null };

  /* 이번 주 월요일 00:00 KST 의 실제 epoch(ms) */
  function boardWeekStartTs(ts) {
    var t = (ts != null && isFinite(Number(ts))) ? Number(ts) : Date.now();
    var k = t + 9 * 3600 * 1000;
    var dow = new Date(k).getUTCDay();            // 0=일 ... 6=토
    var back = (dow + 6) % 7;                      // 월요일까지 거슬러 갈 일수
    var dayStartK = Math.floor(k / 86400000) * 86400000;
    return dayStartK - back * 86400000 - 9 * 3600 * 1000;
  }
  function boardKstMonthDay(ms) {
    var d = new Date(Number(ms) + 9 * 3600 * 1000);
    return (d.getUTCMonth() + 1) + '/' + d.getUTCDate();
  }
  function boardKstWeekday(ms) {
    var d = new Date(Number(ms) + 9 * 3600 * 1000);
    return '일월화수목금토'.charAt(d.getUTCDay());
  }
  function boardWeekPeriodText(ts) {
    var start = boardWeekStartTs(ts);
    var end = start + 6 * 86400000;
    return boardKstMonthDay(start) + '(' + boardKstWeekday(start) + ') ~ ' + boardKstMonthDay(end) + '(' + boardKstWeekday(end) + ') 진행 중';
  }
  function boardWeeklyEntryFromUser(u, nowTs) {
    if (!u) return null;
    var d = (u.app_data && typeof u.app_data === 'object') ? u.app_data : {};
    if (d.banned === true) return null;
    var hist = Array.isArray(d.paperHistory) ? d.paperHistory : [];
    var start = boardWeekStartTs(nowTs);
    var weeklyPnl = 0, weeklyCost = 0, weeklySellCount = 0;
    for (var i = 0; i < hist.length; i++) {
      var r = hist[i];
      if (!r || typeof r !== 'object' || r.side !== 'sell') continue;
      var rts = Number(r.ts != null ? r.ts : r.time) || 0;
      if (!(rts >= start)) continue;
      var pnl = paperRecordRealizedPnl(r);
      if (pnl == null || !isFinite(Number(pnl))) continue;
      pnl = Number(pnl);
      var qty = Number(r.qty) || 0;
      var avgBuy = Number(r.avgBuyKrw != null ? r.avgBuyKrw : r.avgBuyLocal) || 0;
      var cost = qty * avgBuy;
      if (!(cost > 0)) {
        var totalKrw = Number(r.totalKrw != null ? r.totalKrw : (Number(r.priceKrw || r.priceLocal || 0) * qty)) || 0;
        cost = totalKrw - pnl;
      }
      if (!(cost > 0)) cost = 0;
      weeklyPnl += pnl;
      weeklyCost += cost;
      weeklySellCount += 1;
    }
    if (!weeklySellCount || !(weeklyCost > 0) || weeklyPnl < 0) return null;
    var weeklyPct = weeklyPnl / weeklyCost * 100;
    if (!isFinite(weeklyPct)) return null;
    var prof = computeAntProfileForData(d);
    var st = prof.stats;
    var principal = Number(st.principal) || 0;
    var totalAsset = Number(st.totalAsset);
    if (!isFinite(totalAsset)) totalAsset = 0;
    return {
      username: String(u.username || ''),
      nick: boardTrimNick(d.antNickname || '') || '익명개미',
      title: antTitleIsValid(d.antTitle) ? String(d.antTitle).replace(/\s+/g, ' ').trim() : '',
      isAdmin: boardIsAdminUserRow(u),
      isMe: !!(authState.username && String(u.username || '') === authState.username),
      weeklyPnl: weeklyPnl, weeklyCost: weeklyCost, weeklyPct: weeklyPct, weeklySellCount: weeklySellCount,
      pct: weeklyPct, totalAsset: totalAsset, principal: principal, sellCount: st.sellCount,
      levelText: prof.levelText, rankName: prof.rank.name,
      achievedCount: prof.achievedCount, totalBadges: prof.totalBadges, userRow: u
    };
  }
  function boardBuildWeeklyRanking(rows, nowTs) {
    var list = [];
    var arr = Array.isArray(rows) ? rows : [];
    for (var i = 0; i < arr.length; i++) {
      var e = boardWeeklyEntryFromUser(arr[i], nowTs);
      if (e) list.push(e);
    }
    list.sort(function (a, b) {
      if (b.weeklyPct !== a.weeklyPct) return b.weeklyPct - a.weeklyPct;
      if (b.weeklyPnl !== a.weeklyPnl) return b.weeklyPnl - a.weeklyPnl;
      if (b.weeklySellCount !== a.weeklySellCount) return b.weeklySellCount - a.weeklySellCount;
      return String(a.username).localeCompare(String(b.username));
    });
    var top = list.slice(0, 10);
    for (var k = 0; k < top.length; k++) top[k].rank = k + 1;
    return top;
  }
  function boardWeeklyRowHtml(e) {
    var idx = (Number(e.rank) || 1) - 1;
    var medal = idx === 0 ? '🥇' : (idx === 1 ? '🥈' : (idx === 2 ? '🥉' : String(idx + 1)));
    var medalCls = idx < 3 ? 'rank-medal' : 'rank-medal num';
    var dir = e.weeklyPct > 0 ? 'up' : (e.weeklyPct < 0 ? 'down' : 'flat');
    var pctText = (e.weeklyPct > 0 ? '+' : '') + Number(e.weeklyPct).toFixed(2) + '%';
    return '<button type="button" class="rank-row' + (e.isMe ? ' me' : '') + '" data-rank-username="' + esc(e.username) + '">' +
      '<span class="' + medalCls + '" data-rank-medal="' + (idx + 1) + '">' + medal + '</span>' +
      '<span class="rank-main">' +
        '<span class="rank-nick-row"><span class="rank-nick">' + esc(e.nick) + '</span>' +
          boardTitleBadgeHtml(e.title) +
          (e.isMe ? '<span class="rank-me-tag">나</span>' : '') +
          (e.isAdmin ? '<span class="board-admin-badge">👑 관리자</span>' : '') + '</span>' +
        '<span class="rank-sub"><span class="board-lv">' + esc(e.levelText || 'Lv.1') + '</span>' +
          '<span class="rank-rankname">주간 ' + esc(String(Number(e.weeklySellCount) || 0)) + '회 매도 · 손익 ' + esc(boardSignedWon(e.weeklyPnl)) + '</span></span>' +
      '</span>' +
      '<span class="rank-pct ' + dir + '">' + esc(pctText) + '</span>' +
    '</button>';
  }
  function renderWeeklyLeague() {
    var body = document.getElementById('weeklyLeagueBody');
    if (!body) return;
    if (weeklyLeagueState.loading && !(weeklyLeagueState.entries && weeklyLeagueState.entries.length)) {
      body.innerHTML = '<div class="board-state" id="weeklyLeagueLoading">주간 리그를 불러오는 중…</div>';
      return;
    }
    if (weeklyLeagueState.error && !(weeklyLeagueState.entries && weeklyLeagueState.entries.length)) {
      body.innerHTML = '<div class="board-state board-state-error" id="weeklyLeagueError">' +
        '<div class="board-state-title">주간 리그를 불러오지 못했어요</div>' +
        '<div class="board-state-sub">' + esc(weeklyLeagueState.error) + '</div>' +
        '<button type="button" class="board-retry-btn" id="btnWeeklyLeagueRetry">↻ 다시 시도</button>' +
      '</div>';
      return;
    }
    var period = boardWeekPeriodText();
    var head = '<div class="rank-weekly-period" id="weeklyLeaguePeriod">⚔️ 이번 주 리그 · ' + esc(period) + '</div>' +
      '<div class="rank-intro" id="weeklyLeagueIntro">이번 주 월요일 00:00(KST) 이후 매도 거래의 실현손익 합계와 실현수익률 순위예요. 이번 주 실현손익 0원 이상인 개미만 보여요.</div>' +
      '<div class="rank-weekly-note" id="weeklyLeagueNote">※ 순위는 투자 금액이 아닌 이번 주 매도 실현수익률(%) 기준으로 매겨집니다. (동점 시 수익 금액 → 매도 횟수 순)</div>';
    if (!weeklyLeagueState.entries.length) {
      body.innerHTML = head + '<div class="board-state" id="weeklyLeagueEmpty">' +
        '<div class="board-state-title">이번 주는 아직 주간 리그 기록이 없어요</div>' +
        '<div class="board-state-sub">이번 주(' + esc(period) + ') 매도 실현손익 0원 이상인 개미가 아직 없어요.</div>' +
      '</div>';
      return;
    }
    body.innerHTML = head + weeklyLeagueState.entries.map(boardWeeklyRowHtml).join('') +
      (weeklyLeagueState.error ? '<div class="board-msg err">' + esc(weeklyLeagueState.error) + '</div>' : '');
  }
  function loadWeeklyLeague() {
    if (weeklyLeagueState.loading && weeklyLeagueState.promise) return weeklyLeagueState.promise;
    weeklyLeagueState.loading = true;
    weeklyLeagueState.error = '';
    if (weeklyLeagueState.open) renderWeeklyLeague();
    weeklyLeagueState.promise = boardApi('GET', 'gaemigul_users?select=username,app_data,updated_at&order=updated_at.desc&limit=1000', null).then(function (data) {
      weeklyLeagueState.loading = false;
      weeklyLeagueState.promise = null;
      weeklyLeagueState.entries = boardBuildWeeklyRanking(data);
      weeklyLeagueState.loadedAt = Date.now();
      renderWeeklyLeague();
      return weeklyLeagueState.entries;
    }, function () {
      weeklyLeagueState.loading = false;
      weeklyLeagueState.promise = null;
      weeklyLeagueState.error = '주간 리그를 불러오지 못했어요. 네트워크 연결을 확인해 주세요.';
      renderWeeklyLeague();
      return null;
    });
    return weeklyLeagueState.promise;
  }
  function openWeeklyLeague() {
    closeDrawer();
    weeklyLeagueState.open = true;
    var modal = document.getElementById('weeklyLeagueModal');
    if (modal) modal.classList.remove('hidden');
    renderWeeklyLeague();
    return loadWeeklyLeague();
  }
  function closeWeeklyLeague() {
    weeklyLeagueState.open = false;
    var modal = document.getElementById('weeklyLeagueModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }
  function isWeeklyLeagueOpen() {
    var modal = document.getElementById('weeklyLeagueModal');
    return !!(weeklyLeagueState.open && modal && !modal.classList.contains('hidden'));
  }
  function onWeeklyLeagueBodyClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnWeeklyLeagueRetry')) { loadWeeklyLeague(); return; }
    var row = t.closest('[data-rank-username]');
    if (row) {
      var un = row.getAttribute('data-rank-username') || '';
      var entry = null;
      for (var i = 0; i < weeklyLeagueState.entries.length; i++) if (weeklyLeagueState.entries[i].username === un) { entry = weeklyLeagueState.entries[i]; break; }
      if (entry) openOtherAntProfile({ user: entry.userRow, entry: entry });
    }
  }

  /* ============================================================
   * 🐜 v2.0.6: 다른 개미 프로필 구경 (#antUserProfileModal)
   *  - 자유게시판 글/댓글 작성자 닉네임 · 수익률 랭킹 행 탭으로 열림
   *  - 표시: 닉네임 + Lv.N 등급명 (+ 👑 관리자) · 모의투자 수익률 & 매도 거래 수 · 업적 배지 N/30 + 칩
   * ============================================================ */
  function buildOtherProfileFromUser(row, fallbackLevel) {
    var d = (row && row.app_data && typeof row.app_data === 'object') ? row.app_data : {};
    var prof = computeAntProfileForData(d);
    var st = prof.stats;
    var principal = Number(st.principal) || 0;
    var hasPaper = principal > 0;
    var pct = hasPaper ? (Number(st.totalAsset) - principal) / principal * 100 : null;
    var nick = boardTrimNick(d.antNickname || '');
    if (!nick) nick = '익명개미';
    return {
      username: String((row && row.username) || ''),
      nick: nick,
      title: antTitleIsValid(d.antTitle) ? String(d.antTitle).replace(/\s+/g, ' ').trim() : '',   // 🎖️ v2.0.9
      levelText: prof.levelText || (fallbackLevel || 'Lv.1'),
      rankName: prof.rank ? prof.rank.name : '',
      isAdmin: boardIsAdminUserRow(row),
      hasPaper: hasPaper, pct: pct, sellCount: st.sellCount,
      achievedCount: prof.achievedCount, totalBadges: prof.totalBadges,
      badges: prof.badges.filter(function (b) { return b.achieved; }),
      notFound: false
    };
  }

  function renderAntUserProfile() {
    var body = document.getElementById('antUserProfileBody');
    if (!body) return;
    var st = antUserProfileState;
    if (st.loading) {
      body.innerHTML = '<div class="ant-up-state" id="antUserProfileLoading">🐜 개미 프로필을 불러오는 중…</div>';
      return;
    }
    if (st.error) {
      body.innerHTML = '<div class="ant-up-state err" id="antUserProfileError">' + esc(st.error) + '</div>';
      return;
    }
    var p = st.profile;
    if (!p) {
      body.innerHTML = '<div class="ant-up-state" id="antUserProfileEmpty">표시할 프로필이 없어요.</div>';
      return;
    }
    var adminBadge = p.isAdmin ? '<span class="ant-up-tag" id="antUserProfileAdmin">👑 관리자</span>' : '';
    var rankLine = p.rankName ? ('<span class="ant-up-rank-name" id="antUserProfileRankName">' + esc(p.rankName) + '</span>') : '';
    var head = '<div class="ant-up-head" id="antUserProfileHead">' +
      '<span class="ant-up-nick" id="antUserProfileNick">' + esc(p.nick) + '</span>' +
      (p.title ? '<span class="ant-title-badge ant-up-title" id="antUserProfileTitle">[' + esc(p.title) + ']</span>' : '') +
      '<span class="ant-up-lv" id="antUserProfileLevel">' + esc(p.levelText || 'Lv.1') + '</span>' +
      rankLine + adminBadge +
    '</div>';
    var statsHtml;
    if (p.hasPaper) {
      var dir = p.pct > 0 ? 'up' : (p.pct < 0 ? 'down' : 'flat');
      statsHtml = '<div class="ant-up-stat-grid" id="antUserProfileStats">' +
        '<div class="ant-up-stat"><div class="ant-up-stat-label">모의투자 수익률</div>' +
          '<div class="ant-up-stat-val ' + dir + '" id="antUserProfileReturn">' + esc((p.pct > 0 ? '+' : '') + p.pct.toFixed(2) + '%') + '</div></div>' +
        '<div class="ant-up-stat"><div class="ant-up-stat-label">매도 거래 수</div>' +
          '<div class="ant-up-stat-val" id="antUserProfileSellCount">' + esc(fmtNum(p.sellCount) + '회') + '</div></div>' +
      '</div>';
    } else if (p.notFound) {
      statsHtml = '<div class="ant-up-stat-grid" id="antUserProfileStats">' +
        '<div class="ant-up-stat"><div class="ant-up-stat-label">모의투자 수익률</div>' +
          '<div class="ant-up-stat-val muted" id="antUserProfileReturn">프로필 정보를 찾을 수 없어요</div></div>' +
      '</div>';
    } else {
      statsHtml = '<div class="ant-up-stat-grid" id="antUserProfileStats">' +
        '<div class="ant-up-stat"><div class="ant-up-stat-label">모의투자 수익률</div>' +
          '<div class="ant-up-stat-val muted" id="antUserProfileReturn">모의투자 시작 전</div></div>' +
      '</div>';
    }
    var chips = p.badges && p.badges.length
      ? p.badges.map(function (b) {
          return '<span class="ant-up-badge-chip" data-ant-up-badge="' + esc(b.id) + '">' + b.emoji + ' ' + esc(b.name) + '</span>';
        }).join('')
      : '<div class="ant-up-empty" id="antUserProfileNoBadges">아직 획득한 배지가 없어요.</div>';
    var badgesHtml = '<div class="ant-up-badge-head"><span class="ant-up-badge-title">업적 배지</span>' +
      '<span class="ant-up-badge-count" id="antUserProfileBadgeCount">업적 ' + esc(String(p.achievedCount)) + ' / ' + esc(String(p.totalBadges)) + ' 달성</span></div>' +
      '<div class="ant-up-badge-chips" id="antUserProfileBadges">' + chips + '</div>';
    body.innerHTML = head + statsHtml + badgesHtml +
      '<div class="ant-up-note">개미굴 모의투자 기록 기준 · 다른 개미의 관심종목·계정 정보는 보여 주지 않아요.</div>';
  }

  function openOtherAntProfile(info) {
    info = info || {};
    antUserProfileState.open = true;
    antUserProfileState.error = '';
    var modal = document.getElementById('antUserProfileModal');
    if (modal) modal.classList.remove('hidden');
    if (info.entry) {
      antUserProfileState.loading = false;
      antUserProfileState.nick = info.entry.nick || '';
      antUserProfileState.profile = {
        username: info.entry.username, nick: info.entry.nick || '익명개미', title: info.entry.title || '', levelText: info.entry.levelText || 'Lv.1',
        rankName: info.entry.rankName || '', isAdmin: !!info.entry.isAdmin,
        hasPaper: info.entry.principal > 0, pct: info.entry.principal > 0 ? ((info.entry.totalAsset - info.entry.principal) / info.entry.principal * 100) : null,
        sellCount: info.entry.sellCount || 0,
        achievedCount: info.entry.achievedCount, totalBadges: info.entry.totalBadges,
        badges: (info.entry.userRow ? computeAntProfileForData((info.entry.userRow.app_data && typeof info.entry.userRow.app_data === 'object') ? info.entry.userRow.app_data : {}).badges.filter(function (b) { return b.achieved; }) : []),
        notFound: false
      };
      renderAntUserProfile();
      return Promise.resolve(antUserProfileState.profile);
    }
    if (info.user) {
      antUserProfileState.loading = false;
      antUserProfileState.profile = buildOtherProfileFromUser(info.user, info.levelText || '');
      renderAntUserProfile();
      return Promise.resolve(antUserProfileState.profile);
    }
    var nick = boardTrimNick(info.nick || '');
    var lvl = String(info.level || '');
    antUserProfileState.nick = nick;
    antUserProfileState.levelText = lvl;
    if (!nick) {
      antUserProfileState.loading = false;
      antUserProfileState.error = '닉네임 정보가 없어 개미 프로필을 찾을 수 없어요.';
      renderAntUserProfile();
      return Promise.resolve(null);
    }
    antUserProfileState.loading = true;
    antUserProfileState.profile = null;
    renderAntUserProfile();
    return boardApi('GET', 'gaemigul_users?select=username,app_data,updated_at&limit=1000', null).then(function (data) {
      var rows = Array.isArray(data) ? data : [];
      var found = null;
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var ad = (row && row.app_data && typeof row.app_data === 'object') ? row.app_data : {};
        if (boardTrimNick(ad.antNickname || '') === nick) { found = row; break; }
      }
      antUserProfileState.loading = false;
      if (found) {
        antUserProfileState.profile = buildOtherProfileFromUser(found, lvl);
      } else {
        antUserProfileState.profile = {
          username: '', nick: nick, title: '', levelText: lvl || 'Lv.1', rankName: '',
          isAdmin: boardContainsImpersonation(nick), hasPaper: false, pct: null, sellCount: 0,
          achievedCount: 0, totalBadges: ANT_BADGES.length, badges: [], notFound: true
        };
      }
      renderAntUserProfile();
      return antUserProfileState.profile;
    }, function () {
      antUserProfileState.loading = false;
      antUserProfileState.error = '개미 프로필을 불러오지 못했어요. 네트워크를 확인해 주세요.';
      renderAntUserProfile();
      return null;
    });
  }

  function closeOtherAntProfile() {
    antUserProfileState.open = false;
    antUserProfileState.loading = false;
    antUserProfileState.error = '';
    var modal = document.getElementById('antUserProfileModal');
    if (modal) modal.classList.add('hidden');
    return true;
  }
  function isOtherAntProfileOpen() {
    var modal = document.getElementById('antUserProfileModal');
    return !!(antUserProfileState.open && modal && !modal.classList.contains('hidden'));
  }

  /* ---------- 🐜 내 개미 정보 닉네임 카드 ---------- */
  function boardAntNickCardHtml() {
    var nick = getAntNickname();
    var admin = isBoardAdminAuthorized();
    var title = getAntTitle();
    var msg = nick
      ? ('현재 닉네임: ' + esc(nick) + (title ? ' ' + boardTitleBadgeHtml(title) : '') + (admin ? ' · 👑 관리자 인증됨' : '') + ' · 자유게시판 글·댓글에 이 닉네임과 등급' + (title ? '·대표 칭호' : '') + '이 표시돼요.')
      : '닉네임을 정하면 자유게시판 글·댓글에 자동으로 표시돼요. (2~12자)';
    var titleBadge = title ? (' <span class="ant-title-badge" id="antTitleBadge">[' + esc(title) + ']</span>') : '<span class="ant-title-badge hidden" id="antTitleBadge"></span>';
    return '<div class="ant-nick-card" id="antNickCard">' +
      '<div class="ant-nick-label">내 개미 닉네임' + titleBadge + (admin ? ' <span class="ant-nick-admin-badge">👑 관리자 인증됨</span>' : '') + '</div>' +
      '<div class="ant-nick-row">' +
        '<input id="antNickInput" class="ant-nick-input" type="text" maxlength="12" placeholder="2~12자 닉네임" aria-label="내 개미 닉네임" value="' + esc(nick) + '">' +
        '<button type="button" id="btnAntNickSave" class="ant-nick-save">저장</button>' +
      '</div>' +
      '<input id="antNickAdminPin" class="ant-nick-admin-input" type="password" maxlength="32" autocomplete="off" placeholder="관리자라면 관리자 비밀번호 입력 (선택)" aria-label="관리자 비밀번호 (선택)">' +
      '<div class="ant-nick-msg" id="antNickMsg">' + msg + '</div>' +
    '</div>';
  }
  function boardSetAntNickMsg(text, isErr, isOk) {
    var el = document.getElementById('antNickMsg');
    if (el) { el.textContent = text; el.className = 'ant-nick-msg' + (isErr ? ' err' : (isOk ? ' ok' : '')); }
  }
  function saveAntNicknameFromInput() {
    var inp = document.getElementById('antNickInput');
    var pinInp = document.getElementById('antNickAdminPin');
    var res = saveAntNickname(inp ? inp.value : '', pinInp ? pinInp.value : '');
    if (res.ok) {
      renderAntProfileUI();
      boardSetAntNickMsg(res.admin ? ('👑 관리자 인증 완료 · 닉네임을 저장했어요: ' + res.nickname) : ('닉네임을 저장했어요: ' + res.nickname), false, true);
      boardToast(res.admin ? '👑 관리자 인증 완료 · 닉네임을 저장했어요.' : ('닉네임을 저장했어요: ' + res.nickname));
      if (boardState.open) renderBoard();
    } else {
      boardSetAntNickMsg(res.error, true, false);
      if (res.code === 'profanity' || res.code === 'impersonation') boardToast(res.error);
    }
    return res;
  }
  function onAntNickClick(e) {
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnAntNickSave')) { saveAntNicknameFromInput(); return; }
    /* 🎖️ v2.0.9: 업적 배지 카드 탭 → 대표 칭호 장착/해제 */
    var titleEl = t.closest('[data-ant-title]');
    if (titleEl) { toggleAntTitle(titleEl.getAttribute('data-ant-title') || ''); return; }
    /* 🔐 v2.0.5: 계정 카드 · 관리자 대시보드 */
    if (t.closest('#btnAntCloudSave')) { onAntCloudSaveClick(); return; }
    if (t.closest('#btnAntLogout')) { onAntLogoutClick(); return; }
    if (t.closest('#btnAntAccountInfo')) { authState.showAccountInfo = !authState.showAccountInfo; renderAntProfileUI(); return; }
    if (t.closest('#btnAdminRefresh')) { authFetchUsers(); return; }
    var banBtn = t.closest('[data-admin-ban]');
    if (banBtn) { authToggleBan(banBtn.getAttribute('data-admin-ban')); return; }
    var pwBtn = t.closest('[data-admin-resetpw]');
    if (pwBtn) { authResetUserPassword(pwBtn.getAttribute('data-admin-resetpw')); return; }
  }
  function onAntNickKeydown(e) {
    var t = e && e.target;
    if (!t) return;
    if (e.key === 'Enter' && (t.id === 'antNickInput' || t.id === 'antNickAdminPin')) { saveAntNicknameFromInput(); }
  }

  /* ============================================================
   * 🔐 v2.0.5: 로그인 · 회원가입 · 계정별 클라우드 저장 · 👑 관리자 대시보드
   *  - Supabase public.gaemigul_users (id · username UNIQUE · password_hash SHA-256 hex ·
   *    app_data jsonb · updated_at · created_at)
   *  - WebView fetch → Supabase REST (자유게시판과 같은 Origin: null CORS 경로)
   *  - 세션: 자동 로그인 유지 ON → storage(stockchart.auth_session.v1 · localStorage), OFF → sessionStorage
   *  - 평문 비밀번호는 저장하지 않는다 (SHA-256 해시만 전송·비교)
   * ============================================================ */
  var AUTH_SUPABASE_URL = 'https://blrjldkrzrazptqsfzpc.supabase.co';
  var AUTH_API_KEY = 'sb_publishable_MMRO4xqdhaxyui987Cq-cw_8Frm5x4O';
  var AUTH_USERS_TABLE = 'gaemigul_users';
  var AUTH_SESSION_KEY = 'stockchart.auth_session.v1';
  var AUTH_ADMIN_USERNAME = 'admin3240';
  var AUTH_SAVE_DEBOUNCE_MS = 1500;
  var AUTH_HEARTBEAT_MS = 60000;
  var AUTH_ONLINE_WINDOW_MS = 2 * 60 * 1000;
  var AUTH_MIN_PW = 6;
  var AUTH_USERNAME_RE = /^[a-z0-9]{4,16}$/;
  var AUTH_BANNED_MSG = '이용이 정지된 계정입니다. 관리자에게 문의하세요.';
  var AUTH_LOGIN_FAIL_MSG = '아이디 또는 비밀번호가 올바르지 않아요.';
  var AUTH_NET_ERR_MSG = '네트워크 연결을 확인하고 다시 시도해 주세요.';
  var AUTH_ACCOUNT_KEYS = [
    STORAGE_KEY, US_STORAGE_KEY, PAPER_KEY, PAPER_HISTORY_KEY, PAPER_ORDERS_KEY,
    PRICE_ALERTS_KEY, PAPER_FEE_KEY, BOARD_NICK_KEY, BOARD_TITLE_KEY, BOARD_LIKED_KEY, BOARD_ADMIN_FLAG_KEY,
    SURGE_ALERT_SENT_KEY, PRICE_ALERT_SENT_KEY
  ];

  var authState = {
    username: '', appData: {}, isAdmin: false, screen: 'none',
    busy: false, saveTimer: null, saveTimerPending: false,
    heartbeatTimer: null, heartbeatOn: false, heartbeatBusy: false,
    users: [], usersStatus: 'idle', usersError: '', usersLoading: false,
    tempPassword: null, showAccountInfo: false, cloudStatus: '',
    lastSaveAt: 0, lastHeartbeatAt: 0, lastActivityAt: 0,
    inviteCode: ''   // 🎟️ v2.0.6: admin3240 app_data.inviteCode (관리자 대시보드에서 설정)
  };

  function authNormalizeUsername(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
  /* 🎟️ v2.0.6: 회원가입 초대 코드 — 대문자 · 앞뒤 공백 trim */
  function authNormalizeInviteCode(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
  function authGenerateInviteCode() {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    for (var i = 0; i < 6; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
    return out;
  }
  /* admin3240 행의 app_data.inviteCode 조회 (네트워크 실패 → null) */
  function authFetchInviteCode() {
    return authApi('GET', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(AUTH_ADMIN_USERNAME) + '&select=app_data', null).then(function (data) {
      var row = (Array.isArray(data) && data[0]) ? data[0] : null;
      var ad = (row && row.app_data && typeof row.app_data === 'object') ? row.app_data : {};
      var code = authNormalizeInviteCode(ad.inviteCode || '');
      authState.inviteCode = code;
      return code;
    }, function () { return null; });
  }
  /* 관리자 대시보드: 초대 코드 저장(또는 '' 로 해제) — admin3240 행의 기존 app_data(isAdmin · paper 등)는 그대로 보존 */
  function authSaveInviteCode(raw) {
    var code = authNormalizeInviteCode(raw);
    return authApi('GET', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(AUTH_ADMIN_USERNAME) + '&select=app_data', null).then(function (data) {
      var row = (Array.isArray(data) && data[0]) ? data[0] : null;
      if (!row) throw new Error('admin-missing');
      var prev = (row.app_data && typeof row.app_data === 'object') ? row.app_data : {};
      var next = {};
      for (var k in prev) if (Object.prototype.hasOwnProperty.call(prev, k)) next[k] = prev[k];
      next.inviteCode = code;
      return authApi('PATCH', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(AUTH_ADMIN_USERNAME), { app_data: next }, 'return=representation').then(function (res) {
        var r2 = (Array.isArray(res) && res[0]) ? res[0] : ((res && res.app_data) ? res : null);
        var ad2 = (r2 && r2.app_data && typeof r2.app_data === 'object') ? r2.app_data : next;
        authState.inviteCode = authNormalizeInviteCode(ad2.inviteCode || '');
        var users = Array.isArray(authState.users) ? authState.users : [];
        for (var i = 0; i < users.length; i++) if (users[i] && String(users[i].username || '') === AUTH_ADMIN_USERNAME) users[i].app_data = ad2;
        renderAdminDashboardUI();
        toast(code ? ('🎟️ 회원가입 초대 코드를 설정했어요: ' + code) : '🎟️ 초대 코드를 해제했어요. 누구나 가입할 수 있어요.');
        return { ok: true, inviteCode: code };
      }, function () {
        toast('초대 코드를 저장하지 못했어요. 네트워크를 확인해 주세요.');
        return { ok: false, error: 'network' };
      });
    }, function () {
      toast('초대 코드를 저장하지 못했어요. 네트워크를 확인해 주세요.');
      return { ok: false, error: 'network' };
    });
  }
  function authInputVal(id) { var el = document.getElementById(id); return (el && el.value != null) ? String(el.value) : ''; }
  function authPad2(n) { return (n < 10 ? '0' : '') + n; }
  function authFormatTime(ms) {
    var d = new Date(Number(ms) || 0);
    if (!isFinite(d.getTime())) return '';
    return d.getFullYear() + '.' + authPad2(d.getMonth() + 1) + '.' + authPad2(d.getDate()) + ' ' + authPad2(d.getHours()) + ':' + authPad2(d.getMinutes());
  }
  function authRelTime(iso) {
    var t = Date.parse(String(iso || ''));
    if (!isFinite(t)) return '—';
    var diff = Date.now() - t;
    if (diff < 0) diff = 0;
    var sec = Math.floor(diff / 1000);
    if (sec < 10) return '방금 전';
    if (sec < 60) return sec + '초 전';
    var min = Math.floor(sec / 60);
    if (min < 60) return min + '분 전';
    var hr = Math.floor(min / 60);
    if (hr < 24) return hr + '시간 전';
    var day = Math.floor(hr / 24);
    if (day < 7) return day + '일 전';
    return authFormatTime(t);
  }

  /* ---------- Supabase REST (gaemigul_users) ---------- */
  function authHttpCall(method, path, headers, body) {
    var fetchFn = null;
    try { fetchFn = (typeof window.fetch === 'function') ? window.fetch : ((typeof fetch === 'function') ? fetch : null); } catch (e0) { fetchFn = null; }
    if (!fetchFn) return Promise.reject(new Error('fetch 를 사용할 수 없습니다'));
    var opts = { method: method, headers: headers };
    if (body !== null && typeof body !== 'undefined' && method !== 'GET' && method !== 'HEAD') opts.body = body;
    try { return Promise.resolve(fetchFn.call(window, AUTH_SUPABASE_URL + '/rest/v1/' + path, opts)); }
    catch (e) { return Promise.reject(e); }
  }

  function authApi(method, path, bodyObj, prefer) {
    var headers = { 'apikey': AUTH_API_KEY, 'Accept': 'application/json' };
    var body = null;
    if (bodyObj !== undefined && bodyObj !== null) {
      headers['Content-Type'] = 'application/json';
      try { body = JSON.stringify(bodyObj); } catch (e) { body = ''; }
    }
    if (prefer) headers['Prefer'] = prefer;
    return Promise.resolve().then(function () {
      return authHttpCall(method, path, headers, body);
    }).then(function (r) {
      var txtP = (r && typeof r.text === 'function') ? r.text() : '';
      return Promise.resolve(txtP).then(function (t) {
        var data = null;
        if (t) { try { data = JSON.parse(String(t)); } catch (e) { data = null; } }
        if (!r || !r.ok) {
          var err = new Error('auth http ' + (r && r.status));
          err.status = r && r.status;
          err.body = data || t;
          throw err;
        }
        return data;
      });
    });
  }

  function authFetchUser(username) {
    var u = authNormalizeUsername(username);
    if (!u) return Promise.resolve(null);
    return authApi('GET', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(u) + '&select=*', null).then(function (data) {
      if (Array.isArray(data) && data.length) return data[0];
      return null;
    });
  }

  /* ---------- 관리자 판별 ---------- */
  function authComputeAdmin(username, appData) {
    if (String(username || '') === AUTH_ADMIN_USERNAME) return true;
    return !!(appData && appData.isAdmin === true);
  }
  function authIsAdminSession() { return !!authState.username && !!authState.isAdmin; }

  /* ---------- 세션 저장 (자동 로그인 유지) ---------- */
  function authReadSession() {
    var raw = null;
    try { raw = storage.get(AUTH_SESSION_KEY); } catch (e) { raw = null; }
    if (!raw) { try { raw = window.sessionStorage.getItem(AUTH_SESSION_KEY); } catch (e) { raw = null; } }
    if (!raw) return null;
    try {
      var o = JSON.parse(String(raw));
      if (o && typeof o.username === 'string' && o.username) return o;
    } catch (e) {}
    return null;
  }
  function authWriteSession(username, remember) {
    var val = JSON.stringify({ username: username, remember: !!remember, at: Date.now() });
    try {
      if (remember) {
        storage.set(AUTH_SESSION_KEY, val);
        try { window.sessionStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
      } else {
        storage.set(AUTH_SESSION_KEY, '');
        try { window.sessionStorage.setItem(AUTH_SESSION_KEY, val); } catch (e) {}
      }
    } catch (e) {}
    return true;
  }
  function authClearSession() {
    try { storage.set(AUTH_SESSION_KEY, ''); } catch (e) {}
    try { window.sessionStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
    return true;
  }

  /* ---------- 로컬 계정 데이터 초기화 · app_data 적용 ---------- */
  function authResetLocalAccountState() {
    for (var i = 0; i < AUTH_ACCOUNT_KEYS.length; i++) {
      try { storage.set(AUTH_ACCOUNT_KEYS[i], ''); } catch (e) {}
    }
    return true;
  }

  function authApplyAppData(data) {
    var d = (data && typeof data === 'object') ? data : {};
    try {
      if (d.watchlist && d.watchlist.KR && Array.isArray(d.watchlist.KR.groups)) storage.set(STORAGE_KEY, JSON.stringify(d.watchlist.KR));
      if (d.watchlist && d.watchlist.US && Array.isArray(d.watchlist.US.groups)) storage.set(US_STORAGE_KEY, JSON.stringify(d.watchlist.US));
      if (d.paper && isFinite(Number(d.paper.cash)) && Array.isArray(d.paper.holdings)) storage.set(PAPER_KEY, JSON.stringify(d.paper));
      if (Array.isArray(d.paperHistory)) storage.set(PAPER_HISTORY_KEY, JSON.stringify(d.paperHistory));
      if (Array.isArray(d.paperOrders)) storage.set(PAPER_ORDERS_KEY, JSON.stringify(d.paperOrders));
      if (d.priceAlerts && typeof d.priceAlerts === 'object' && !Array.isArray(d.priceAlerts)) storage.set(PRICE_ALERTS_KEY, JSON.stringify(d.priceAlerts));
      /* 💸 v2.0.8: paperFee 는 항상 ON 고정 — 예전 계정의 false 값도 무시 */
      if (typeof d.antNickname === 'string' && d.antNickname) storage.set(BOARD_NICK_KEY, boardTrimNick(d.antNickname));
      /* 🎖️ v2.0.9: 대표 칭호 app_data.antTitle 복원 (허용된 배지 칭호만) */
      if (typeof d.antTitle === 'string' && antTitleIsValid(d.antTitle)) storage.set(BOARD_TITLE_KEY, String(d.antTitle).replace(/\s+/g, ' ').trim());
      else storage.set(BOARD_TITLE_KEY, '');
    } catch (e) {}
    authReloadLocalState();
    return true;
  }

  function authReloadLocalState() {
    try {
      loadPaper();
      loadPaperHistory();
      loadPendingOrders();
      loadPriceAlerts();
      loadPaperFeeSetting();
      loadAntNickname();
      loadAntTitle();
      watchlists.KR = loadWatchlistFor('KR');
      watchlists.US = loadWatchlistFor('US');
      watchlist = watchlists[currentMarket];
      renderList();
      updateListQuotes();
      updateAllSignals();
      renderPaper();
      renderPaperHistoryCard();
      renderPendingOrders();
      renderPriceAlertUI();
      refreshAlertUI();
      renderDrawerReportSummary();
      renderDrawerPnlCalSummary();
      renderAntProfileUI();
      renderDrawerState();
      if (boardState.open) renderBoard();
      syncBackgroundAlertsNative();
      syncWidgetDataNative(true);
    } catch (e) {}
    return true;
  }

  function authSwitchLocalAccount(appData) {
    authResetLocalAccountState();
    authApplyAppData(appData);
    return true;
  }

  /* ---------- 현재 로컬 상태 → app_data ---------- */
  function collectAppData() {
    var prev = (authState.appData && typeof authState.appData === 'object') ? authState.appData : {};
    var d = {};
    /* 관리자 · 정지 플래그는 서버가 정하는 값 — 그대로 유지한다 */
    if (prev.isAdmin === true) d.isAdmin = true;
    if (prev.banned === true) d.banned = true;
    var nick = getAntNickname();
    if (nick) d.antNickname = nick;
    /* 🎖️ v2.0.9: 대표 칭호 — 클라우드 app_data.antTitle (예: "💎 다이아 손") */
    var title = getAntTitle();
    if (title) d.antTitle = title;
    d.watchlist = { KR: watchlists.KR, US: watchlists.US };
    d.paper = { cash: paper.cash, principal: paper.principal, holdings: paper.holdings };
    d.paperHistory = paperHistory;
    d.paperOrders = pendingOrders;
    d.paperFee = !!paperFeeEnabled;
    d.priceAlerts = priceAlerts;
    /* 🏆 v2.0.6: 수익률 랭킹용 스냅숏 — 다른 유저가 내 현재 총자산·수익률을 볼 수 있게 저장 */
    try {
      var rs = computeAntStats();
      var rsPrincipal = Number(paper.principal) || 0;
      d.rankSnapshot = {
        totalAsset: Math.round(Number(rs.totalAsset) || 0),
        principal: Math.round(rsPrincipal),
        pct: rsPrincipal > 0 ? Number((((Number(rs.totalAsset) || 0) - rsPrincipal) / rsPrincipal * 100).toFixed(2)) : 0,
        sellCount: Number(rs.sellCount) || 0,
        updatedAt: new Date().toISOString()
      };
    } catch (e) {}
    d.savedAt = new Date().toISOString();
    return d;
  }

  /* ---------- 클라우드 자동 저장 (디바운스 1.5초) ---------- */
  function scheduleCloudSave() {
    if (!authState.username) return false;
    authState.saveTimerPending = true;
    if (authState.saveTimer) { try { clearTimeout(authState.saveTimer); } catch (e) {} }
    try {
      authState.saveTimer = setTimeout(function () {
        authState.saveTimer = null;
        authState.saveTimerPending = false;
        cloudSaveNow('auto');
      }, AUTH_SAVE_DEBOUNCE_MS);
    } catch (e) { authState.saveTimer = null; }
    return true;
  }

  function cloudSaveNow(reason) {
    if (!authState.username) return Promise.resolve(null);
    if (authState.saveTimer) { try { clearTimeout(authState.saveTimer); } catch (e) {} }
    authState.saveTimer = null;
    authState.saveTimerPending = false;
    var u = authState.username;
    authState.lastSaveAt = Date.now();
    var uEnc = encodeURIComponent(u);
    return authFetchUser(u).then(function (row) {
      if (!row) { return { ok: false, error: 'account-missing' }; }
      var srv = (row.app_data && typeof row.app_data === 'object') ? row.app_data : {};
      if (srv.banned === true) return authHandleBannedSync(u);
      authState.appData = srv;
      authState.isAdmin = authComputeAdmin(u, srv);
      var data = collectAppData();
      var nowIso = new Date().toISOString();
      return authApi('PATCH', AUTH_USERS_TABLE + '?username=eq.' + uEnc, { app_data: data, updated_at: nowIso }, 'return=representation').then(function (res) {
        var row2 = (Array.isArray(res) && res[0]) ? res[0] : res;
        if (row2 && row2.app_data && typeof row2.app_data === 'object') {
          if (row2.app_data.banned === true) return authHandleBannedSync(u);
          authState.appData = row2.app_data;
          authState.isAdmin = authComputeAdmin(u, row2.app_data);
        }
        authState.cloudStatus = 'saved';
        return { ok: true, savedAt: nowIso, reason: reason || '' };
      }, function () {
        authState.cloudStatus = 'error';
        return { ok: false, error: 'network' };
      });
    }, function () {
      authState.cloudStatus = 'error';
      return { ok: false, error: 'network' };
    });
  }

  function authTouchNow() {
    if (!authState.username) return Promise.resolve(null);
    var u = authState.username;
    authState.lastActivityAt = Date.now();
    return authApi('PATCH', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(u), { updated_at: new Date().toISOString() }).then(function (res) {
      var row = (Array.isArray(res) && res[0]) ? res[0] : res;
      var d = (row && row.app_data && typeof row.app_data === 'object') ? row.app_data : null;
      if (d && d.banned === true) return authHandleBannedSync(u);
      return { ok: true };
    }, function () { return { ok: false }; });
  }

  /* ---------- 하트비트 (60초마다 최근 활동 시간 갱신 + 벤 확인) ---------- */
  function authHeartbeat() {
    if (!authState.username) return Promise.resolve(null);
    if (authState.heartbeatBusy) return Promise.resolve(null);
    if (typeof appActive !== 'undefined' && !appActive) return Promise.resolve(null);
    authState.heartbeatBusy = true;
    authState.lastHeartbeatAt = Date.now();
    authState.lastActivityAt = Date.now();
    var u = authState.username;
    return authApi('PATCH', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(u), { updated_at: new Date().toISOString() }).then(function (res) {
      authState.heartbeatBusy = false;
      var row = (Array.isArray(res) && res[0]) ? res[0] : res;
      var d = (row && row.app_data && typeof row.app_data === 'object') ? row.app_data : null;
      if (d && d.banned === true) return authHandleBannedSync(u);
      return { ok: true };
    }, function () {
      authState.heartbeatBusy = false;
      return { ok: false };
    });
  }
  function startAuthHeartbeat() {
    if (authState.heartbeatOn) return false;
    authState.heartbeatOn = true;
    try { authState.heartbeatTimer = setInterval(function () { authHeartbeat(); }, AUTH_HEARTBEAT_MS); } catch (e) { authState.heartbeatTimer = null; }
    return true;
  }
  function authStopHeartbeat() {
    authState.heartbeatOn = false;
    if (authState.heartbeatTimer) { try { clearInterval(authState.heartbeatTimer); } catch (e) {} }
    authState.heartbeatTimer = null;
    return true;
  }

  /* ---------- 벤 처리 ---------- */
  function authHandleBannedSync(username) {
    if (authState.username && authState.username === username) {
      authLogout(AUTH_BANNED_MSG);
      try { toast(AUTH_BANNED_MSG); } catch (e) {}
      try { confirmDialog(AUTH_BANNED_MSG, '확인'); } catch (e) {}
    }
    return { ok: false, banned: true, error: AUTH_BANNED_MSG };
  }

  /* ---------- 화면 전환 ---------- */
  function authSetLoginMsg(text, isErr) {
    var el = document.getElementById('authLoginMsg');
    if (el) { el.textContent = text || ''; el.className = 'auth-msg' + (isErr ? ' err' : (text ? ' ok' : '')); }
  }
  function authSetSignupMsg(text, isErr) {
    var el = document.getElementById('authSignupMsg');
    if (el) { el.textContent = text || ''; el.className = 'auth-msg' + (isErr ? ' err' : (text ? ' ok' : '')); }
  }
  function authClearMsgs() { authSetLoginMsg('', false); authSetSignupMsg('', false); }
  function authClearInputs() {
    var ids = ['authLoginId', 'authLoginPw', 'authSignupId', 'authSignupPw', 'authSignupPw2', 'authSignupNick'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) try { el.value = ''; } catch (e) {}
    }
  }
  function authShowScreen(which) {
    var w = which === 'signup' ? 'signup' : 'login';
    authState.screen = w;
    var sc = document.getElementById('authScreen');
    if (sc) sc.classList.remove('hidden');
    var lp = document.getElementById('authLoginPanel');
    var sp = document.getElementById('authSignupPanel');
    if (lp) lp.classList.toggle('hidden', w !== 'login');
    if (sp) sp.classList.toggle('hidden', w !== 'signup');
    return w;
  }
  function authHideScreen() {
    authState.screen = 'none';
    var sc = document.getElementById('authScreen');
    if (sc) sc.classList.add('hidden');
    return true;
  }

  /* ---------- 아이디 · 닉네임 검증 (사칭 금지어 · 비속어) ---------- */
  function authValidateUsername(u) {
    u = authNormalizeUsername(u);
    if (!AUTH_USERNAME_RE.test(String(u || ''))) return '아이디는 영문·숫자 4~16자로 입력해 주세요.';
    if (boardContainsImpersonation(u)) return '운영자·관리자·GM 등 사칭 우려가 있는 단어는 아이디에 사용할 수 없어요.';
    if (boardContainsProfanity(u)) return BOARD_PROFANITY_MSG;
    return '';
  }
  function authValidateNickname(raw) {
    var v = boardTrimNick(raw);
    if (!v) return '초기 닉네임을 입력해 주세요.';
    if (v.length < 2 || v.length > 12) return '닉네임은 2~12자로 입력해 주세요.';
    if (v.indexOf('|') >= 0) return '닉네임에는 | 문자를 넣을 수 없어요.';
    if (boardContainsProfanity(v)) return BOARD_PROFANITY_MSG;
    if (boardContainsImpersonation(v)) return BOARD_IMPERSONATION_MSG;
    return '';
  }

  /* ---------- 로그인 · 회원가입 ---------- */
  function authEnterAccount(username, appData, remember) {
    authState.username = String(username || '');
    authState.appData = (appData && typeof appData === 'object') ? appData : {};
    authState.isAdmin = authComputeAdmin(authState.username, authState.appData);
    authState.lastActivityAt = Date.now();
    authSwitchLocalAccount(authState.appData);
    authWriteSession(authState.username, remember !== false);
    authClearMsgs();
    authHideScreen();
    startAuthHeartbeat();
    authTouchNow();
    refreshNoticeUnreadCount(true);   // 🔔 v2.1.3: 로그인하면 안 읽은 새 공지사항 개수 조회
    refreshChatUnreadCount(true);   // 💬 v2.1.5: 로그인하면 안 읽은 새 채팅 개수 조회
    return { ok: true, username: authState.username, isAdmin: authState.isAdmin };
  }

  function authLogin(usernameRaw, password, remember) {
    var u = authNormalizeUsername(usernameRaw);
    var pw = String(password == null ? '' : password);
    if (!u) return Promise.resolve({ ok: false, error: '아이디를 입력해 주세요.' });
    if (!pw) return Promise.resolve({ ok: false, error: '비밀번호를 입력해 주세요.' });
    return authFetchUser(u).then(function (row) {
      if (!row) return { ok: false, error: AUTH_LOGIN_FAIL_MSG };
      if (String(row.password_hash || '').toLowerCase() !== sha256Hex(pw)) return { ok: false, error: AUTH_LOGIN_FAIL_MSG };
      var data = (row.app_data && typeof row.app_data === 'object') ? row.app_data : {};
      if (data.banned === true) return { ok: false, error: AUTH_BANNED_MSG, banned: true };
      var entered = authEnterAccount(row.username || u, data, remember !== false);
      return { ok: true, username: entered.username, isAdmin: entered.isAdmin };
    }, function () {
      return { ok: false, error: '로그인하지 못했어요. ' + AUTH_NET_ERR_MSG };
    });
  }

  function authSignup(usernameRaw, password, password2, nickRaw, inviteRaw) {
    var u = authNormalizeUsername(usernameRaw);
    var pw = String(password == null ? '' : password);
    var pw2 = String(password2 == null ? '' : password2);
    var nick = boardTrimNick(nickRaw);
    var invite = authNormalizeInviteCode(inviteRaw);
    var err = authValidateUsername(u);
    if (err) return Promise.resolve({ ok: false, error: err });
    if (pw.length < AUTH_MIN_PW) return Promise.resolve({ ok: false, error: '비밀번호는 6자 이상으로 입력해 주세요.' });
    if (pw !== pw2) return Promise.resolve({ ok: false, error: '비밀번호 확인이 일치하지 않아요.' });
    err = authValidateNickname(nick);
    if (err) return Promise.resolve({ ok: false, error: err });
    /* 🎟️ v2.0.6: admin3240 의 app_data.inviteCode 가 설정되어 있으면 일치할 때만 가입 허용 */
    return authFetchInviteCode().then(function (required) {
      if (required === null) return { ok: false, error: '초대 코드를 확인하지 못했어요. ' + AUTH_NET_ERR_MSG };
      if (required && invite !== required) return { ok: false, error: '올바른 초대 코드를 입력해 주세요.' };
      return authFetchUser(u).then(function (row) {
        if (row) return { ok: false, error: '이미 사용 중인 아이디예요.' };
        var nowIso = new Date().toISOString();
        var appData = { isAdmin: false, banned: false, antNickname: nick, savedAt: nowIso };
        var payload = { username: u, password_hash: sha256Hex(pw), app_data: appData, updated_at: nowIso, created_at: nowIso };
        return authApi('POST', AUTH_USERS_TABLE, payload, 'return=representation').then(function (res) {
          var entered = authEnterAccount(u, appData, true);
          return { ok: true, username: u, nickname: nick, isAdmin: entered.isAdmin };
        }, function (e) {
          if (e && e.status === 409) return { ok: false, error: '이미 사용 중인 아이디예요.' };
          return { ok: false, error: '가입하지 못했어요. ' + AUTH_NET_ERR_MSG };
        });
      }, function () {
        return { ok: false, error: '가입하지 못했어요. ' + AUTH_NET_ERR_MSG };
      });
    });
  }

  function submitAuthLogin() {
    if (authState.busy) return Promise.resolve(null);
    var u = authInputVal('authLoginId');
    var pw = authInputVal('authLoginPw');
    var remEl = document.getElementById('authRemember');
    var remember = remEl ? (remEl.checked !== false) : true;
    if (!authNormalizeUsername(u)) { authSetLoginMsg('아이디를 입력해 주세요.', true); return Promise.resolve(null); }
    if (!pw) { authSetLoginMsg('비밀번호를 입력해 주세요.', true); return Promise.resolve(null); }
    authState.busy = true;
    authSetLoginMsg('로그인 중…', false);
    return authLogin(u, pw, remember).then(function (res) {
      authState.busy = false;
      if (!res || !res.ok) {
        authSetLoginMsg((res && res.error) || AUTH_LOGIN_FAIL_MSG, true);
        return res;
      }
      authClearInputs();
      toast('환영해요, ' + (getAntNickname() || res.username) + '님!');
      return res;
    });
  }

  function submitAuthSignup() {
    if (authState.busy) return Promise.resolve(null);
    authState.busy = true;
    authSetSignupMsg('가입 중…', false);
    return authSignup(authInputVal('authSignupId'), authInputVal('authSignupPw'), authInputVal('authSignupPw2'), authInputVal('authSignupNick'), authInputVal('authSignupInvite')).then(function (res) {
      authState.busy = false;
      if (!res || !res.ok) {
        authSetSignupMsg((res && res.error) || '가입하지 못했어요.', true);
        return res;
      }
      authClearInputs();
      toast('가입 완료! 환영해요, ' + (res.nickname || res.username) + '님!');
      return res;
    });
  }

  /* ---------- 세션 복원 · 로그아웃 ---------- */
  function authVerifySession() {
    var u = authState.username;
    if (!u) return Promise.resolve(null);
    return authFetchUser(u).then(function (row) {
      if (!row) { authLogout('로그인 정보를 찾을 수 없어요. 다시 로그인해 주세요.'); return null; }
      var data = (row.app_data && typeof row.app_data === 'object') ? row.app_data : {};
      if (data.banned === true) { authLogout(AUTH_BANNED_MSG); return null; }
      authState.appData = data;
      authState.isAdmin = authComputeAdmin(row.username || u, data);
      authState.lastActivityAt = Date.now();
      authSwitchLocalAccount(data);
      authHideScreen();
      startAuthHeartbeat();
      authTouchNow();
      refreshNoticeUnreadCount(true);   // 🔔 v2.1.3: 자동 로그인(앱 시작) → 안 읽은 새 공지사항 개수 조회
      refreshChatUnreadCount(true);   // 💬 v2.1.5: 자동 로그인(앱 시작) → 안 읽은 새 채팅 개수 조회
      return row;
    }, function () {
      authState.username = '';
      authState.isAdmin = false;
      authSetLoginMsg('로그인 정보를 확인하지 못했어요. ' + AUTH_NET_ERR_MSG, true);
      return null;
    });
  }

  function authGateAfterSplash() {
    if (authState.screen !== 'none' || authState.username) return Promise.resolve(false);
    var sess = authReadSession();
    if (!sess || !sess.username) { authClearMsgs(); authShowScreen('login'); return Promise.resolve(false); }
    authState.username = String(sess.username);
    authState.isAdmin = false;
    authShowScreen('login');
    authSetLoginMsg('자동 로그인 확인 중…', false);
    return authVerifySession();
  }

  function authLogout(message) {
    authStopHeartbeat();
    if (authState.saveTimer) { try { clearTimeout(authState.saveTimer); } catch (e) {} }
    authState.saveTimer = null;
    authState.saveTimerPending = false;
    authState.username = '';
    authState.appData = {};
    authState.isAdmin = false;
    authState.users = [];
    authState.usersStatus = 'idle';
    authState.usersError = '';
    authState.usersLoading = false;
    authState.tempPassword = null;
    authState.showAccountInfo = false;
    authState.cloudStatus = '';
    authState.busy = false;
    authClearSession();
    authResetLocalAccountState();
    authReloadLocalState();
    authClearMsgs();
    authShowScreen('login');
    if (message) authSetLoginMsg(message, true);
    return true;
  }

  /* ---------- 관리자 대시보드 ---------- */
  function authFindUser(username) {
    var u = String(username || '');
    var arr = Array.isArray(authState.users) ? authState.users : [];
    for (var i = 0; i < arr.length; i++) if (arr[i] && String(arr[i].username || '') === u) return arr[i];
    return null;
  }

  function authFetchUsers() {
    if (!authIsAdminSession()) return Promise.resolve(null);
    if (authState.usersLoading) return Promise.resolve(authState.users);
    authState.usersLoading = true;
    authState.usersStatus = 'loading';
    authState.usersError = '';
    renderAntProfileUI();
    return authApi('GET', AUTH_USERS_TABLE + '?select=username,app_data,updated_at,created_at&order=created_at.asc', null).then(function (data) {
      authState.usersLoading = false;
      authState.users = Array.isArray(data) ? data : [];
      authState.usersStatus = 'ready';
      for (var ui = 0; ui < authState.users.length; ui++) {
        var ur = authState.users[ui];
        if (ur && String(ur.username || '') === AUTH_ADMIN_USERNAME) {
          authState.inviteCode = authNormalizeInviteCode((ur.app_data && ur.app_data.inviteCode) || '');
          break;
        }
      }
      renderAntProfileUI();
      return authState.users;
    }, function () {
      authState.usersLoading = false;
      authState.usersStatus = 'error';
      authState.usersError = '회원 목록을 불러오지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.';
      renderAntProfileUI();
      return null;
    });
  }

  /* 🐜 v2.1.3: 보호 계정 — 관리자 대시보드에서도 실수로 벤(차단)·비밀번호 초기화가 실행되지 않게 막는다.
   * 일반 사용자 화면(랭킹·게시판·프로필 등)에는 아무 표시도 하지 않는 조용한 보호.
   * 🐜 v2.1.4: version.json 의 protectedAccounts 목록을 앱 시작·업데이트 확인 때 읽어와 합친다.
   *  - 새로 추가된 계정도 APK 재설치 없이 자동으로 보호 대상이 된다.
   *  - 마지막으로 받은 목록은 localStorage 에 캐시해 두었다가 다음 실행 때 바로 적용한다. */
  var PROTECTED_ACCOUNT_USERNAMES = ['bokkeumbap98', 'burgerkim02'];
  var PROTECTED_ACCOUNTS_CACHE_KEY = 'stockchart.protected_accounts.v1';
  var remoteProtectedAccounts = [];
  function normalizeProtectedUsername(username) {
    return String(username || '').trim().toLowerCase();
  }
  function addRemoteProtectedAccount(username) {
    var u = normalizeProtectedUsername(username);
    if (!u) return false;
    if (remoteProtectedAccounts.indexOf(u) < 0) remoteProtectedAccounts.push(u);
    return true;
  }
  function loadCachedProtectedAccounts() {
    var list = null;
    try { list = JSON.parse(localStorage.getItem(PROTECTED_ACCOUNTS_CACHE_KEY) || '[]'); } catch (e) { list = null; }
    if (Array.isArray(list)) {
      for (var i = 0; i < list.length; i++) addRemoteProtectedAccount(list[i]);
    }
    return remoteProtectedAccounts.slice();
  }
  function applyRemoteProtectedAccounts(list) {
    if (!Array.isArray(list)) return remoteProtectedAccounts.slice();
    for (var i = 0; i < list.length; i++) addRemoteProtectedAccount(list[i]);
    try { localStorage.setItem(PROTECTED_ACCOUNTS_CACHE_KEY, JSON.stringify(remoteProtectedAccounts)); } catch (e) {}
    return remoteProtectedAccounts.slice();
  }
  function getRemoteProtectedAccounts() {
    return remoteProtectedAccounts.slice();
  }
  function getProtectedAccountUsernames() {
    var out = PROTECTED_ACCOUNT_USERNAMES.slice();
    for (var i = 0; i < remoteProtectedAccounts.length; i++) {
      if (out.indexOf(remoteProtectedAccounts[i]) < 0) out.push(remoteProtectedAccounts[i]);
    }
    return out;
  }
  function isProtectedAccount(username) {
    var u = normalizeProtectedUsername(username);
    if (!u) return false;
    return getProtectedAccountUsernames().indexOf(u) >= 0;
  }
  function protectedAccountBlockMsg(action) {
    /* 🐜 v2.1.3 (steering): 어떤 단어로도 특정하지 않고 조용히 변경 불가 안내만 */
    return '이 계정은 변경할 수 없습니다.';
  }
  loadCachedProtectedAccounts();   // 🐜 v2.1.4: localStorage 캐시된 보호 계정 목록을 앱 시작 시 바로 적용

  function authToggleBan(username) {
    var u = String(username || '');
    if (!u) return Promise.resolve(null);
    /* 🐜 v2.1.3: 보호 계정은 벤/해제 불가 */
    if (isProtectedAccount(u)) { toast(protectedAccountBlockMsg('ban')); return Promise.resolve({ ok: false, blocked: true, protected: true, username: u }); }
    if (u === authState.username) { toast('본인 계정은 정지할 수 없어요.'); return Promise.resolve(null); }
    var target = authFindUser(u);
    var prev = (target && target.app_data && typeof target.app_data === 'object') ? target.app_data : {};
    var next = !(prev.banned === true);
    var nextData = {};
    for (var k in prev) if (Object.prototype.hasOwnProperty.call(prev, k)) nextData[k] = prev[k];
    nextData.banned = next;
    return authApi('PATCH', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(u), { app_data: nextData }, 'return=representation').then(function (res) {
      var row = (Array.isArray(res) && res[0]) ? res[0] : ((res && res.username) ? res : null);
      if (target) target.app_data = (row && row.app_data && typeof row.app_data === 'object') ? row.app_data : nextData;
      renderAntProfileUI();
      toast(next ? ('🚫 ' + u + ' 회원을 정지했어요.') : ('✅ ' + u + ' 회원의 정지를 해제했어요.'));
      return { ok: true, username: u, banned: next };
    }, function () {
      toast('정지 상태를 바꾸지 못했어요. 네트워크를 확인해 주세요.');
      return { ok: false };
    });
  }

  function authGenerateTempPassword() {
    var n = Math.floor(1000 + Math.random() * 9000);
    return 'gm' + n;
  }

  function authResetUserPassword(username) {
    var u = String(username || '');
    if (!u) return Promise.resolve(null);
    /* 🐜 v2.1.3: 보호 계정은 비밀번호 초기화 불가 */
    if (isProtectedAccount(u)) { toast(protectedAccountBlockMsg('reset')); return Promise.resolve({ ok: false, blocked: true, protected: true, username: u }); }
    var pw = authGenerateTempPassword();
    var hash = sha256Hex(pw);
    return authApi('PATCH', AUTH_USERS_TABLE + '?username=eq.' + encodeURIComponent(u), { password_hash: hash }, 'return=representation').then(function () {
      authState.tempPassword = { username: u, password: pw, at: Date.now() };
      renderAntProfileUI();
      toast('🔑 ' + u + ' 임시 비밀번호를 만들었어요: ' + pw);
      return { ok: true, username: u, password: pw };
    }, function () {
      toast('임시 비밀번호를 만들지 못했어요. 네트워크를 확인해 주세요.');
      return { ok: false };
    });
  }

  function onAntCloudSaveClick() {
    if (!authState.username) { toast('로그인하면 클라우드에 저장할 수 있어요.'); return Promise.resolve(null); }
    toast('☁️ 클라우드에 저장하는 중…');
    return cloudSaveNow('manual').then(function (res) {
      if (res && res.ok) { toast('☁️ 클라우드에 저장했어요.'); renderAntProfileUI(); }
      else if (!(res && res.banned)) toast('저장하지 못했어요. 네트워크를 확인해 주세요.');
      return res;
    });
  }

  function onAntLogoutClick() {
    if (!authState.username) return false;
    authLogout('');
    toast('로그아웃했어요.');
    return true;
  }

  /* ---------- 내 개미 정보 — 관리자 헤더 · 계정 카드 · 관리자 대시보드 HTML ---------- */
  function antAdminHeaderHtml() {
    if (!authIsAdminSession()) return '';
    var p = computeAntProfile();
    return '<div class="ant-admin-header" id="antAdminHeader">' +
      '<div class="ant-admin-badges">' +
        '<span class="ant-admin-gold-badge" id="antAdminBadge">👑 관리자</span>' +
        '<span class="ant-admin-id-chip" id="antAdminIdChip">ID: ' + esc(authState.username) + '</span>' +
      '</div>' +
      '<div class="ant-admin-name">' + esc(getAntNickname() || 'Admin') + ' <span>개미굴 운영 관리자</span></div>' +
      '<div class="ant-admin-perm" id="antAdminPerm">자유게시판 글·댓글 즉시 삭제 권한 활성화됨</div>' +
      '<div class="ant-admin-rank">투자 등급: ' + esc(p.rankText) + ' · 업적 ' + p.achievedCount + '/' + p.totalBadges + ' 달성</div>' +
    '</div>';
  }

  function antAccountCardHtml() {
    var u = authState.username;
    if (!u) return '';
    var admin = authIsAdminSession();
    var info = '';
    if (authState.showAccountInfo) {
      info = '<div class="ant-account-info" id="antAccountInfo">아이디: <b>' + esc(u) + '</b>' + (admin ? ' (관리자 전용)' : '') +
        (authState.lastSaveAt ? ' · 마지막 클라우드 저장 ' + esc(authFormatTime(authState.lastSaveAt)) : '') + '</div>';
    }
    return '<div class="ant-account-card" id="antAccountCard">' +
      '<div class="ant-account-title">계정 및 클라우드 동기화</div>' +
      '<div class="ant-account-id" id="antAccountIdLine">로그인 계정: <b>' + esc(u) + '</b>' + (admin ? ' (관리자 전용)' : '') + '</div>' +
      '<div class="ant-account-sub">관심종목 · 모의투자 · 거래내역 · 닉네임 자동 저장 중</div>' +
      '<div class="ant-account-actions">' +
        '<button type="button" id="btnAntAccountInfo" class="ant-account-btn">계정 정보(ID)</button>' +
        '<button type="button" id="btnAntCloudSave" class="ant-account-btn">지금 클라우드 저장</button>' +
        '<button type="button" id="btnAntLogout" class="ant-account-btn danger">로그아웃</button>' +
      '</div>' + info +
    '</div>';
  }

  function antAdminGradeText(u) {
    if (u && String(u.username || '') === AUTH_ADMIN_USERNAME) return '관리자';
    if (u && u.app_data && u.app_data.isAdmin === true) return '관리자';
    return '일반 회원';
  }
  function antAdminNickOf(u) {
    var d = (u && u.app_data && typeof u.app_data === 'object') ? u.app_data : {};
    return String(d.antNickname || '—');
  }
  function antAdminIsBanned(u) {
    return !!(u && u.app_data && u.app_data.banned === true);
  }

  function antAdminOnlineRowHtml(u) {
    var un = String(u.username || '');
    return '<div class="ant-admin-online-row" data-admin-online="' + esc(un) + '">' +
      '<span class="ant-admin-online-id"><b>' + esc(un) + '</b> · ' + esc(antAdminNickOf(u)) + '</span>' +
      '<span class="ant-admin-online-time">' + esc(authRelTime(u.updated_at)) + '</span>' +
    '</div>';
  }

  function antAdminUserRowHtml(u) {
    var un = String(u.username || '');
    var banned = antAdminIsBanned(u);
    var grade = antAdminGradeText(u);
    var self = (un === authState.username);
    var protectedAcct = isProtectedAccount(un);   // 🐜 v2.1.3: 보호 계정은 벤·비밀번호 초기화 버튼 비활성화
    return '<div class="ant-admin-user-row' + (banned ? ' banned' : '') + '" data-admin-user="' + esc(un) + '">' +
      '<div class="ant-admin-user-top">' +
        '<span class="ant-admin-user-id"><b>' + esc(un) + '</b> <span class="ant-admin-user-nick">' + esc(antAdminNickOf(u)) + '</span></span>' +
        '<span class="ant-admin-user-grade' + (grade === '관리자' ? ' admin' : '') + '">' + esc(grade) + '</span>' +
        '<span class="ant-admin-user-state ' + (banned ? 'banned' : 'ok') + '">' + (banned ? '정지됨' : '정상') + '</span>' +
      '</div>' +
      '<div class="ant-admin-user-meta">마지막 접속: ' + esc(authFormatTime(Date.parse(String(u.updated_at || '')))) + ' (' + esc(authRelTime(u.updated_at)) + ')</div>' +
      '<div class="ant-admin-user-actions">' +
        (protectedAcct
          ? '<span class="ant-admin-user-lock">이 계정은 변경할 수 없습니다.</span>'
          : '<button type="button" class="ant-admin-act ' + (banned ? 'unban' : 'ban') + '" data-admin-ban="' + esc(un) + '"' + (self ? ' disabled' : '') + '>' + (banned ? '✅ 해제' : '🚫 벤') + '</button>' +
            '<button type="button" class="ant-admin-act pw" data-admin-resetpw="' + esc(un) + '">🔑 임시 비번 초기화</button>') +
      '</div>' +
    '</div>';
  }

  function antAdminDashboardHtml() {
    if (!authIsAdminSession()) return '';
    var users = Array.isArray(authState.users) ? authState.users : [];
    var now = Date.now();
    var online = [];
    for (var i = 0; i < users.length; i++) {
      var t = Date.parse(String((users[i] && users[i].updated_at) || ''));
      if (isFinite(t) && (now - t) <= AUTH_ONLINE_WINDOW_MS) online.push(users[i]);
    }
    var tempHtml = '';
    if (authState.tempPassword) {
      tempHtml = '<div class="ant-admin-temp-pw" id="antAdminTempPw">' +
        '<div class="ant-admin-temp-line">🔑 <b>' + esc(authState.tempPassword.username) + '</b> 임시 비밀번호: <b class="ant-admin-temp-val" id="antAdminTempPwVal">' + esc(authState.tempPassword.password) + '</b></div>' +
        '<div class="ant-admin-temp-note">이 화면을 닫으면 다시 보이지 않아요. 회원에게 직접 전달하세요.</div>' +
      '</div>';
    }
    var body = '';
    if (authState.usersLoading || authState.usersStatus === 'loading') {
      body = '<div class="ant-admin-state" id="antAdminLoading">회원 목록을 불러오는 중…</div>';
    } else if (authState.usersStatus === 'error') {
      body = '<div class="ant-admin-state err" id="antAdminError">' + esc(authState.usersError || '회원 목록을 불러오지 못했어요.') + '</div>';
    } else {
      var onlineRows = online.length ? online.map(antAdminOnlineRowHtml).join('') : '<div class="ant-admin-empty">지금 접속 중인 회원이 없어요.</div>';
      var allRows = users.length ? users.map(antAdminUserRowHtml).join('') : '<div class="ant-admin-empty">아직 가입한 회원이 없어요.</div>';
      body = '<div class="ant-admin-section" id="antAdminOnline">' +
          '<div class="ant-admin-section-title">🟢 현재 접속 중인 회원 (' + online.length + '명)</div>' +
          '<div class="ant-admin-online-list">' + onlineRows + '</div>' +
        '</div>' +
        '<div class="ant-admin-section" id="antAdminAll">' +
          '<div class="ant-admin-section-title">👥 전체 회원 목록 (' + users.length + '명)</div>' +
          '<div class="ant-admin-user-list">' + allRows + '</div>' +
        '</div>';
    }
    return '<div class="ant-admin-dash" id="antAdminDashboard">' +
      '<div class="ant-admin-dash-head">' +
        '<span class="ant-admin-dash-title">👑 관리자 대시보드</span>' +
        '<button type="button" id="btnAdminRefresh" class="ant-admin-refresh">↻ 새로고침</button>' +
      '</div>' + antAdminInviteCardHtml() + tempHtml + body +
    '</div>';
  }

  /* 🎟️ v2.0.6: 회원가입 초대 코드 설정 카드 (관리자 대시보드 상단) */
  function antAdminInviteCardHtml() {
    var code = authNormalizeInviteCode(authState.inviteCode || '');
    var statusHtml = code
      ? '<span class="ant-invite-status set" id="adminInviteStatus">설정됨 · <b id="adminInviteCurrent">' + esc(code) + '</b></span>'
      : '<span class="ant-invite-status unset" id="adminInviteStatus">미설정 · 누구나 가입 가능</span>';
    return '<div class="ant-admin-invite" id="antAdminInviteCard">' +
      '<div class="ant-invite-title">🎟️ 회원가입 초대 코드</div>' +
      '<div class="ant-invite-cur">현재 상태: ' + statusHtml + '</div>' +
      '<div class="ant-invite-row">' +
        '<input id="adminInviteCodeInput" class="ant-invite-input" type="text" maxlength="16" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="초대 코드 (영문·숫자)" aria-label="회원가입 초대 코드" value="' + esc(code) + '">' +
        '<button type="button" id="btnAdminInviteRandom" class="ant-admin-act">🎲 랜덤 생성</button>' +
      '</div>' +
      '<div class="ant-invite-actions">' +
        '<button type="button" id="btnAdminInviteSave" class="ant-admin-act pw">저장</button>' +
        '<button type="button" id="btnAdminInviteClear" class="ant-admin-act ban">해제</button>' +
      '</div>' +
      '<div class="ant-invite-note" id="adminInviteMsg">설정하면 회원가입 때 이 코드를 입력해야 가입할 수 있어요. 해제(빈 값)하면 누구나 가입할 수 있어요.</div>' +
    '</div>';
  }

  /* ---------- 이벤트 연결 ---------- */
  function authBindEvents() {
    var b;
    if ((b = document.getElementById('btnAuthLogin'))) b.addEventListener('click', function () { submitAuthLogin(); });
    if ((b = document.getElementById('btnAuthGoSignup'))) b.addEventListener('click', function () { authClearMsgs(); authShowScreen('signup'); });
    if ((b = document.getElementById('btnAuthGoLogin'))) b.addEventListener('click', function () { authClearMsgs(); authShowScreen('login'); });
    if ((b = document.getElementById('btnAuthSignup'))) b.addEventListener('click', function () { submitAuthSignup(); });
    var loginIds = ['authLoginId', 'authLoginPw'];
    for (var i = 0; i < loginIds.length; i++) {
      (function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('keydown', function (e) { if (e && e.key === 'Enter') submitAuthLogin(); });
      })(loginIds[i]);
    }
    var signupIds = ['authSignupId', 'authSignupPw', 'authSignupPw2', 'authSignupNick'];
    for (var j = 0; j < signupIds.length; j++) {
      (function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener('keydown', function (e) { if (e && e.key === 'Enter') submitAuthSignup(); });
      })(signupIds[j]);
    }
    return true;
  }

  function authInit() {
    authBindEvents();
    return true;
  }

  /* 안드로이드 뒤로가기: 모달 → 상세 → 다른 탭이면 관심종목 탭 → false(앱 종료) */
  window.__androidBack = function () {
    resetAncestorScroll();
    if (authState.screen === 'signup') { authShowScreen('login'); return true; }   // 🔐 v2.0.5: 회원가입 화면 → 로그인 화면
    var modal = document.getElementById('modal');
    if (!modal.classList.contains('hidden')) { closeModal(false); return true; }
    if (isUpdateModalOpen()) { closeUpdateModal(); return true; }
    if (isOrderEditOpen()) { closePendingOrderEdit(); return true; }   // ✏️ v2.1.5: 예약 주문 수정 모달
    if (isReleaseNotesOpen()) { closeReleaseNotes(); return true; }
    if (isAiGuideOpen()) { closeAiTradeGuide(); return true; }
    if (isOtherAntProfileOpen()) { closeOtherAntProfile(); return true; }
    if (isAdminDashboardOpen()) { closeAdminDashboard(); return true; }
    if (isRankOpen()) { closeRanking(); return true; }
    if (isChatOpen()) { chatHandleBack(); return true; }   // 💬 v2.1.5: 실시간 채팅 모달
    if (isBoardOpen()) { boardHandleBack(); return true; }
    if (isAntProfileOpen()) { closeAntProfile(); return true; }
    if (isIpoScheduleOpen()) { closeIpoSchedule(); return true; }
    if (isPaperReportOpen()) { closePaperReport(); return true; }
    if (isOrderConfirmOpen()) { closeOrderConfirm(false); return true; }
    if (isPaperDetailOpen()) { closePaperDetailModal(); return true; }
    if (isTradeHistoryOpen()) { closeTradeHistoryModal(); return true; }
    if (isHelperOpen()) { closeHelper(); return true; }
    if (isBgmPickerOpen()) { closeBgmPicker(); return true; }
    if (isChartSettingsOpen()) { closeChartSettings(); return true; }
    if (isDrawerOpen()) { closeDrawer(); return true; }
    if (isWeeklyLeagueOpen()) { closeWeeklyLeague(); return true; }
    if (newCatOpen) { closeNewCategory(); return true; }
    if (isDetailActive()) { closeDetail(); return true; }
    if ((activeTab === 'search' || activeTab === 'paper') && document.getElementById('themePane').classList.contains('active')) { closeTheme(); return true; }
    if (activeTab !== 'watch') { setActiveTab('watch'); return true; }
    return false;
  };

  window.__onAppPause = function () { appActive = false; };
  window.__onAppResume = function () {
    appActive = true;
    resetAncestorScroll();
    if (authState.username) authHeartbeat();   // 🔐 v2.0.5: 앱 복귀 시 최근 활동 시간 갱신 + 벤 확인
    notifyBgmReady();   // v1.6.8: 앱 복귀 시 BGM 재생 보정
    if (Date.now() - lastQuoteAt > 2500) { refreshQuotes(); refreshIndices(); }
    if (Date.now() - news.fetchedAt > NEWS_INTERVAL_MS) refreshNews(false);
    if (Date.now() - picks.fetchedAt > PICKS_INTERVAL_MS) loadPicks(false);
    refreshPaperQuotesIfHeld(false);
    refreshAlertUI();
    mergeNativeBackgroundSent();
    applyBackgroundExecutions();   // 🎉 v2.0.8: 앱 복귀 시 백그라운드 체결 예약 주문 반영 (중복 방지)
    syncBackgroundAlertsNative();
    syncWidgetDataNative(true);   // 📱 v1.10.0: 앱 복귀 시 홈 화면 위젯 데이터 동기화
  };

  function init() {
    var ocInit = document.getElementById('orderConfirmModal');
    if (ocInit) ocInit.classList.add('hidden');   // 주문 확인 모달은 닫힌 상태로 시작
    var csInit = document.getElementById('chartSettingsModal');
    if (csInit) csInit.classList.add('hidden');   // ⚙️ v1.6.8: 차트 설정 모달도 닫힌 상태로 시작
    loadPaper();
    loadPaperHistory();   // 📜 v1.5.9: 저장된 주식 거래내역 불러오기
    loadPendingOrders();  // ⏳ v1.8.0: 저장된 미체결 예약 주문 불러오기
    loadPriceAlerts();    // 🔔 v1.8.0: 종목별 목표가 알림 불러오기
    loadSurgeAlertSetting();   // 📈 v1.8.0: 관심종목 급등락(±5%) 알림 ON/OFF (기본 ON)
    loadBgWatchSetting();      // 🔔 v1.9.0: 백그라운드 시세 감시 ON/OFF (기본 ON)
    loadPaperFeeSetting();     // 💸 v2.0.8: 모의투자 수수료·세금 반영 항상 ON 고정 (저장값 무시)
    loadAlertSentStates();     // v1.8.0: 당일·방향별 1회 중복 방지 기록
    renderSurgeAlertUI();
    renderTradeModeUI();  // v1.8.0: 주문 방식 버튼 + 예약 주문 목록 초기 렌더
    loadVoiceGender();    // 🔔 v1.5.9: 저장된 알림 목소리 성별(기본 여자 · 민지)
    syncVoiceGenderNative();
    renderVoiceGenderUI();
    loadAlertVolume();    // 🔊 v1.6.3: 저장된 알림음 볼륨(기본 100%)
    syncAlertVolumeNative();
    renderAlertVolumeUI();
    loadBgmVolume();      // 🎵 v1.6.3: 저장된 배경음악 볼륨(기본 30%)
    syncBgmVolumeNative();
    renderBgmVolumeUI();
    loadBgmEnabled();     // 🎵 v1.6.0: 저장된 배경음악 ON/OFF (기본 ON)
    loadBgmTrackState();  // 🎶 v2.0.7: 저장된 BGM 곡 index · 6곡 자동 릴레이
    syncBgmNative();
    renderBgmUi();
    loadGlobalMute();     // 🔇 v1.6.4: 저장된 전체 음소거 상태 (기본 OFF)
    syncGlobalMuteNative();
    renderGlobalMuteUI();
    loadChartSettings();  // ⚙️ v1.6.8: 저장된 차트 설정 불러오기 (기본: 이동평균·거래량·내 주식 평균 ON)
    renderChartControlsVisibility();
    notifyBgmReady();     // 🎵 v1.6.8: 페이지 로드·설정 동기화 완료 후 네이티브 BGM 재생 보정
    hideTopAlertBanner();  // v1.6.4: 상단 알림 배너는 숨긴 상태로 시작
    loadHelperApiKey();   // 🔑 v1.6.1: 저장된 Gemini API 키 불러오기 (없으면 내장 모드)
    renderHelperKeyUI();
    loadHelperTts();      // 🔊 v1.6.1: 저장된 답변 음성 읽기 ON/OFF (기본 ON)
    renderHelperTtsUi();
    var savedTheme = storage.get(THEME_KEY);
    colorTheme = savedTheme === 'light' ? 'light' : 'dark';
    applyColorTheme(colorTheme, false);
    marketStates = { KR: createMarketState(), US: createMarketState() };
    var savedMarket = storage.get(MARKET_KEY);
    currentMarket = savedMarket === 'US' ? 'US' : 'KR';
    watchlists.KR = loadWatchlistFor('KR');
    watchlists.US = loadWatchlistFor('US');
    watchlist = watchlists[currentMarket];
    applyMarketState(currentMarket);
    renderMarketToggle();
    applyMarketCopy();
    renderAppVersion();
    renderIndexBar();
    renderList();
    updateListQuotes();
    updateAllSignals();
    updateHeaderStatus();
    renderNews();
    renderPicks();
    renderPaper();
    renderSearchResults();
    setupChartTouch();
    bindEvents();
    startTimers();
    refreshQuotes();
    refreshIndices();
    refreshPaperQuotesIfHeld(false); // 앱 시작 시 보유 종목이 있으면 메인 요약 카드도 최신 시세로
    refreshNews(false);
    loadPicks(true);
    ensureAllDaily(false);
    renderHotThemes();      // v1.6.6: 주목받는 테마 (한국·미국)
    loadHotThemes(false);
    if (!isUS()) loadThemeCatalog();
    refreshAlertUI();
    mergeNativeBackgroundSent();    // 🔔 v1.9.0: 앱이 꺼진 동안 백그라운드 잡이 보낸 알림 키를 중복 방지 기록에 합침
    applyBackgroundExecutions();    // 🎉 v2.0.8: 백그라운드에서 체결된 예약 주문을 잔고·보유종목·거래내역·캘린더·클라우드에 반영
    syncBackgroundAlertsNative();   // 🔔 v1.9.0: 관심종목·목표가·토글 → 네이티브 SharedPreferences + JobScheduler 동기화
    syncWidgetDataNative(true);     // 📱 v1.10.0: 지수·관심종목·모의투자 요약 → 홈 화면 위젯 동기화
    renderDrawerReportSummary();     // 📊 v1.9.0: 드로어 매매 성과 리포트 요약
    renderDrawerPnlCalSummary();     // 📅 v1.10.2: 드로어 수익률 캘린더 요약
    loadAntNickname();               // 💬 v2.0.4: 내 개미 닉네임 불러오기 (드로어·게시판 표시)
    loadAntTitle();                  // 🎖️ v2.0.9: 대표 칭호 불러오기
    renderAntProfileUI();            // 🐜 v2.0.0: 드로어 내 개미 정보 Lv.N 배지 · 업적 요약
    loadIpoScheduleCache();          // 🗓️ v2.0.1: 저장해 둔 공모주 일정(드로어 `오늘 N건` 배지 즉시 표시)
    renderDrawerIpoScheduleBadge();  // 🗓️ v2.0.1: 드로어 공모주 일정 배지 · 요약
    refreshHangangTemp(false);   // 🌊 v1.6.2: 앱 시작 시 한강 수온 배지 갱신 (5분 캐시)
    authInit();                  // 🔐 v2.0.5: 로그인·회원가입 화면 이벤트 연결
    renderNoticeUnreadBadge();   // 🔔 v2.1.3: 안 읽은 새 공지사항 개수 배지 초기 렌더
    refreshNoticeUnreadCount(false);   // 🔔 v2.1.3: 앱 시작 시 새 공지사항 개수 조회
    renderChatUnreadBadge();   // 💬 v2.1.5: 안 읽은 새 채팅 개수 배지 초기 렌더
    refreshChatUnreadCount(false);   // 💬 v2.1.5: 앱 시작 시 새 채팅 개수 조회
    chatStartClosedPolling();   // 💬 v2.1.5: 채팅방이 닫혀 있을 때 15초마다 안 읽은 채팅 개수 확인
    startSplash();
  }

  // (테스트/디버깅용 내부 함수 노출 — UI에는 영향 없음)
  window.__stockChartInternal = {
    /* 🔗 v2.1.9: 종목명 클릭 → 종목 상세 이동 */
    normalizeStockLinkMarket: normalizeStockLinkMarket, stockLinkMarketOf: stockLinkMarketOf,
    stockLinkAttrs: stockLinkAttrs, stockLinkHtml: stockLinkHtml,
    closeModalsForStockLink: closeModalsForStockLink, openStockDetailFromLink: openStockDetailFromLink,
    onStockLinkClick: onStockLinkClick, onNewsListClick: onNewsListClick, onPaperDetailListClick: onPaperDetailListClick,
    /* ❤️ v2.1.7: 종목 상세 하트 관심종목 토글 */
    isInWatchlist: isInWatchlist, renderDetailWatchHeart: renderDetailWatchHeart, toggleDetailWatchHeart: toggleDetailWatchHeart,
    addStockToGroup: addStockToGroup, removeFromWatchlist: removeFromWatchlist, afterWatchlistChange: afterWatchlistChange, renderDetailAction: renderDetailAction,
    analyze: analyze, computeLevels: computeLevels, parseSise: parseSise, parseQuote: parseQuote,
    calcSMA: calcSMA, calcEMA: calcEMA, calcRSI: calcRSI, calcMACD: calcMACD, calcBB: calcBB, calcATR: calcATR,
    normalizeGroups: normalizeGroups, initialGroups: initialGroups,
    createUserCategory: createUserCategory, groupsWithStock: groupsWithStock, groupsNotContaining: groupsNotContaining,
    newsCodes: newsCodes, parseNewsBlocks: parseNewsBlocks, mergeNewsLists: mergeNewsLists,
    refreshNews: refreshNews, toggleNewsMore: toggleNewsMore, openNewsUrl: openNewsUrl, renderNews: renderNews,
    pickAnalyzeFromCandles: pickAnalyzeFromCandles, selectPicks: selectPicks, loadPicks: loadPicks, renderPicks: renderPicks,
    // ⚡ v2.1.5: 추천종목 TOP 5 거래대금·일중 변동폭 주도주
    pickRowHtml: pickRowHtml, pickIsUsMarket: pickIsUsMarket, fmtPickKrwValue: fmtPickKrwValue, fmtPickUsdValue: fmtPickUsdValue,
    fmtPickTradeValue: fmtPickTradeValue, fmtPickRangeText: fmtPickRangeText, pickMomentumTag: pickMomentumTag, pickApplyMomentumMeta: pickApplyMomentumMeta,
    fetchPickMarket: fetchPickMarket, fetchPickCandidates: fetchPickCandidates, fallbackPick: fallbackPick,
    parseUsQuote: parseUsQuote, parseUsCandles: parseUsCandles, normalizeUsForeignItem: normalizeUsForeignItem,
    fetchUsForeignList: fetchUsForeignList, fetchUsBasic: fetchUsBasic, fetchUsdKrw: fetchUsdKrw,
    // 💵💰 v1.10.0: 실시간 USD/KRW 환율 배지 · 종목 상세 배당 정보
    FX_TTL_MS: FX_TTL_MS, fmtFxRate: fmtFxRate, fmtFxChange: fmtFxChange, fxDirName: fxDirName, fxChangeText: fxChangeText,
    renderFxBadge: renderFxBadge, getFxQuote: function () { return JSON.parse(JSON.stringify(fxQuote)); },
    cleanDividendDate: cleanDividendDate, parseUsDividendInfo: parseUsDividendInfo, parseKrDividend: parseKrDividend,
    renderDividendSection: renderDividendSection, loadManageStatus: loadManageStatus,
    getDividendCache: function () { return JSON.parse(JSON.stringify(dividendCache)); },
    buildVerdict: buildVerdict, renderVerdictPanel: renderVerdictPanel,
    parseInvestorTrend: parseInvestorTrend, loadForeignInvestor: loadForeignInvestor, renderForeignInvestor: renderForeignInvestor,
    parseOrderbook: parseOrderbook, renderOrderbook: renderOrderbook, loadOrderbook: loadOrderbook,
    isManagedDetail: isManagedDetail, loadManageStatus: loadManageStatus, renderManageBadge: renderManageBadge,
    loadPaper: loadPaper, renderPaper: renderPaper, renderPaperMarketToggle: renderPaperMarketToggle,
    renderPaperTotalSummary: renderPaperTotalSummary, paperTotalSummary: paperTotalSummary,
    paperFunBadge: paperFunBadge, PAPER_FUN_TIERS: PAPER_FUN_TIERS, PAPER_FUN_BREAK_EVEN: PAPER_FUN_BREAK_EVEN,
    renderPaperDetailModal: renderPaperDetailModal, openPaperDetailModal: openPaperDetailModal,
    closePaperDetailModal: closePaperDetailModal, isPaperDetailOpen: isPaperDetailOpen,
    renderPaperHistoryCard: renderPaperHistoryCard, paperHistorySummary: paperHistorySummary,
    renderTradeHistoryModal: renderTradeHistoryModal, openTradeHistoryModal: openTradeHistoryModal,
    closeTradeHistoryModal: closeTradeHistoryModal, isTradeHistoryOpen: isTradeHistoryOpen,
    onTradeHistoryMonthShift: onTradeHistoryMonthShift, onTradeHistoryFilterClick: onTradeHistoryFilterClick,
    paperHistoryMonthKey: paperHistoryMonthKey, shiftHistoryMonth: shiftHistoryMonth,
    defaultHistoryMonth: defaultHistoryMonth, historyEntriesForMonth: historyEntriesForMonth,
    getPaperHistory: function () { return paperHistory.slice(); },
    getCurrentCode: e_code_safe,
    openTradeHistoryStock: openTradeHistoryStock, onTradeHistoryListClick: onTradeHistoryListClick,   // ✏️ v2.1.5: 거래내역 종목 탭 → 종목 상세
    loadPaperHistory: loadPaperHistory, recordPaperHistory: recordPaperHistory,
    paperRecordRealizedPnl: paperRecordRealizedPnl, holdingAvgPrice: holdingAvgPrice,
    // 📊 v1.9.0: 매매 성과 리포트 (드로어 전용 상세 모달 · #paperTab 에는 없음)
    normalizeReportPeriod: normalizeReportPeriod, normalizeReportMarket: normalizeReportMarket,
    computePaperReport: computePaperReport, paperReportTrendSvg: paperReportTrendSvg, prHighlightHtml: prHighlightHtml,
    renderPaperReport: renderPaperReport, renderDrawerReportSummary: renderDrawerReportSummary,
    isPaperReportOpen: isPaperReportOpen, openPaperReport: openPaperReport, closePaperReport: closePaperReport,
    setPaperReportPeriod: setPaperReportPeriod, setPaperReportMarket: setPaperReportMarket,
    getPaperReportFilters: function () { return { period: paperReportPeriod, market: paperReportMarket }; },
    onDrawerReportClick: onDrawerReportClick,
    // 🔔 v1.9.0: 백그라운드 시세 감시 (JobScheduler)
    BG_WATCH_KEY: BG_WATCH_KEY, normalizeBgWatch: normalizeBgWatch, loadBgWatchSetting: loadBgWatchSetting,
    isBgWatchEnabled: function () { return !!bgWatchEnabled; }, setBgWatchEnabled: setBgWatchEnabled, toggleBgWatch: toggleBgWatch,
    renderBgWatchUI: renderBgWatchUI, buildBackgroundAlertConfig: buildBackgroundAlertConfig,
    syncBackgroundAlertsNative: syncBackgroundAlertsNative, mergeNativeBackgroundSent: mergeNativeBackgroundSent,
    buildBackgroundAlertConfig: buildBackgroundAlertConfig, applyBackgroundExecutions: applyBackgroundExecutions,
    BG_EXEC_DONE_KEY: BG_EXEC_DONE_KEY, isPaperMarketTradable: isPaperMarketTradable,
    PAPER_MARKET_CLOSED_MSG: PAPER_MARKET_CLOSED_MSG,
    collectWatchCodesForBackground: collectWatchCodesForBackground, collectSentKeysForBackground: collectSentKeysForBackground,
    // 📱 v1.10.0: 홈 화면 위젯 동기화 (시안 1 · 통합형 4×2)
    WIDGET_MAX_WATCH: WIDGET_MAX_WATCH, WIDGET_SYNC_MIN_INTERVAL_MS: WIDGET_SYNC_MIN_INTERVAL_MS,
    getWidgetIndices: function () { return JSON.parse(JSON.stringify(widgetIndices)); },
    buildWidgetData: buildWidgetData, collectWidgetWatch: collectWidgetWatch, widgetFunShort: widgetFunShort,
    cacheWidgetQuotes: cacheWidgetQuotes, syncWidgetDataNative: syncWidgetDataNative,
    refreshWidgetNasdaq: refreshWidgetNasdaq, WIDGET_NASDAQ_TTL_MS: WIDGET_NASDAQ_TTL_MS,
    // 💸 v1.10.0: 모의투자 수수료·세금 반영 ON/OFF
    PAPER_FEE_KEY: PAPER_FEE_KEY, KR_PAPER_FEE_RATE: KR_PAPER_FEE_RATE, KR_PAPER_TAX_RATE: KR_PAPER_TAX_RATE,
    US_PAPER_FEE_RATE: US_PAPER_FEE_RATE, normalizePaperFee: normalizePaperFee,
    loadPaperFeeSetting: loadPaperFeeSetting, renderPaperFeeUI: renderPaperFeeUI,
    isPaperFeeEnabled: function () { return true; }, setPaperFeeEnabled: setPaperFeeEnabled, togglePaperFee: togglePaperFee,
    calcPaperFee: calcPaperFee, reservedBuyOrderFeeKrw: reservedBuyOrderFeeKrw,
    fmtPaperFeeText: fmtPaperFeeText, fmtPaperFeeShort: fmtPaperFeeShort, tradeFeeHtml: tradeFeeHtml,
    // 📈 v1.9.0: 분봉 4종 (1분·5분·15분·60분)
    TF_CONFIG: TF_CONFIG, YAHOO_INTRADAY_MAP: YAHOO_INTRADAY_MAP, isIntradayTf: isIntradayTf, isMinuteTf: isMinuteTf,
    // 📈 v2.2.0: 분봉 캔들 기본 · 선 ↔ 캔들 전환 버튼
    MINUTE_STYLE_KEY: MINUTE_STYLE_KEY, MINUTE_STYLE_LABELS: MINUTE_STYLE_LABELS,
    normalizeMinuteStyle: normalizeMinuteStyle, loadMinuteStyle: loadMinuteStyle, getMinuteStyle: getMinuteStyle,
    isMinuteLineMode: isMinuteLineMode, minuteChartIsLine: minuteChartIsLine,
    updateChartStyleBtn: updateChartStyleBtn, setMinuteStyle: setMinuteStyle, toggleMinuteStyle: toggleMinuteStyle,
    yahooSymbolFor: yahooSymbolFor, parseNaverMinuteChart: parseNaverMinuteChart, parseYahooIntraday: parseYahooIntraday,
    fetchCandles: fetchCandles, getCandles: getCandles,
    loadChartForTf: loadChartForTf, setTfTabs: setTfTabs,
    // 📊📅 v1.10.2: 포트폴리오 비중 도넛 통합 카드 · 수익률 캘린더
    computePortfolioAllocation: computePortfolioAllocation, portfolioDonutSvg: portfolioDonutSvg,
    portfolioCardHtml: portfolioCardHtml, fmtPortfolioRoi: fmtPortfolioRoi,
    fmtPortfolioPctShort: fmtPortfolioPctShort, PORTFOLIO_COLORS: PORTFOLIO_COLORS,
    PORTFOLIO_CASH_COLOR: PORTFOLIO_CASH_COLOR,
    paperHistoryDayKey: paperHistoryDayKey, computePnlCalendarMonth: computePnlCalendarMonth,
    fmtPnlCalendarCell: fmtPnlCalendarCell, pnlCalendarDayDetailHtml: pnlCalendarDayDetailHtml,
    renderPnlCalendar: renderPnlCalendar, openPnlCalendar: openPnlCalendar, closePnlCalendar: closePnlCalendar,
    isPnlCalendarOpen: isPnlCalendarOpen, onPnlCalendarMonthShift: onPnlCalendarMonthShift,
    onPnlCalendarSelectDay: onPnlCalendarSelectDay, onPnlCalendarGridClick: onPnlCalendarGridClick,
    onDrawerPnlCalendarClick: onDrawerPnlCalendarClick, renderDrawerPnlCalSummary: renderDrawerPnlCalSummary,
    getPnlCalendarView: function () { return { open: pnlCalendarOpen, month: pnlCalendarMonth, selected: pnlCalendarSelected }; },
    // 💧 v1.10.2: 물타기 · 평단가 계산기 (#avgDownModal)
    // 🤖 v2.0.0: AI 매매 가이드라인 · 자동 세팅
    AI_GUIDE_KEY_MSG: AI_GUIDE_KEY_MSG, AI_GUIDE_SYSTEM: AI_GUIDE_SYSTEM,
    isAiGuideOpen: isAiGuideOpen, openAiTradeGuide: openAiTradeGuide, closeAiTradeGuide: closeAiTradeGuide,
    runAiTradeGuideAnalysis: runAiTradeGuideAnalysis, loadAiTradeGuide: loadAiTradeGuide,
    buildAiGuideChartJson: buildAiGuideChartJson, aiGuidePayloadForGemini: aiGuidePayloadForGemini,
    parseAiGuideJson: parseAiGuideJson, normalizeAiGuide: normalizeAiGuide, aiGuideTrendTone: aiGuideTrendTone,
    computeLocalAiTradeGuide: computeLocalAiTradeGuide, renderAiTradeGuide: renderAiTradeGuide,
    aiGuideBuyAction: aiGuideBuyAction, aiGuideSellAction: aiGuideSellAction, aiGuideAlertAction: aiGuideAlertAction,
    aiGuideGoApiKey: aiGuideGoApiKey, onAiGuideBodyClick: onAiGuideBodyClick,
    buildAiAutoSetupPlan: buildAiAutoSetupPlan, openAiAutoSetup: openAiAutoSetup, closeAiAutoSetup: closeAiAutoSetup,
    confirmAiAutoSetup: confirmAiAutoSetup, renderAiAutoSetupBox: renderAiAutoSetupBox,
    getAiGuideState: function () {
      return { open: aiGuideOpen, loading: aiGuideLoading, mode: aiGuideMode, lastError: aiGuideLastError || '',
        data: aiGuideData ? JSON.parse(JSON.stringify(aiGuideData)) : null,
        autoOpen: aiGuideAutoOpen, autoPlan: aiGuideAutoPlan ? JSON.parse(JSON.stringify(aiGuideAutoPlan)) : null };
    },
    // 🐜 v2.0.0: 내 개미 정보 (개미 등급 5단계 · 업적 배지 도감 30종)
    ANT_RANKS: ANT_RANKS, ANT_BADGES: ANT_BADGES,
    antRankAchieved: antRankAchieved, computeAntStats: computeAntStats, computeAntProfile: computeAntProfile,
    renderAntProfileUI: renderAntProfileUI, openAntProfile: openAntProfile, closeAntProfile: closeAntProfile,
    isAntProfileOpen: isAntProfileOpen, getAntProfile: computeAntProfile,
    // 💬 v2.0.4: 자유게시판 · 내 개미 닉네임 · 사칭/비속어 필터 · 관리자 인증
    sha256Hex: sha256Hex,
    BOARD_SUPABASE_URL: BOARD_SUPABASE_URL, BOARD_API_KEY: BOARD_API_KEY, BOARD_ADMIN_HASH: BOARD_ADMIN_HASH,
    BOARD_NICK_KEY: BOARD_NICK_KEY, BOARD_LIKED_KEY: BOARD_LIKED_KEY, BOARD_ADMIN_FLAG_KEY: BOARD_ADMIN_FLAG_KEY,
    // 🎖️ v2.0.9: 내 개미 대표 칭호 (업적 배지 장착 · app_data.antTitle · 게시판/랭킹/프로필 표시)
    BOARD_TITLE_KEY: BOARD_TITLE_KEY, antBadgeTitleText: antBadgeTitleText, antTitleIsValid: antTitleIsValid,
    loadAntTitle: loadAntTitle, getAntTitle: getAntTitle, setAntTitle: setAntTitle, toggleAntTitle: toggleAntTitle,
    boardTitleBadgeHtml: boardTitleBadgeHtml,
    BOARD_CATS: BOARD_CATS, BOARD_TABS: BOARD_TABS, BOARD_NOTICE_CATS: BOARD_NOTICE_CATS,
    BOARD_NOTICE_WRITE_LOCK_MSG: BOARD_NOTICE_WRITE_LOCK_MSG, NOTICE_LAST_SEEN_KEY: NOTICE_LAST_SEEN_KEY,
    BOARD_IMPERSONATION_WORDS: BOARD_IMPERSONATION_WORDS, BOARD_PROFANITY_WORDS: BOARD_PROFANITY_WORDS,
    BOARD_IMPERSONATION_MSG: BOARD_IMPERSONATION_MSG, BOARD_PROFANITY_MSG: BOARD_PROFANITY_MSG,
    boardNormText: boardNormText, boardContainsImpersonation: boardContainsImpersonation, boardContainsProfanity: boardContainsProfanity,
    boardAdminPinMatches: boardAdminPinMatches, boardIsAdminPin: boardIsAdminPin,
    loadAntNickname: loadAntNickname, getAntNickname: getAntNickname, saveAntNickname: saveAntNickname,
    saveAntNicknameFromInput: saveAntNicknameFromInput, isBoardAdminAuthorized: isBoardAdminAuthorized, setBoardAdminAuthorized: setBoardAdminAuthorized,
    boardAntNickCardHtml: boardAntNickCardHtml, onAntNickClick: onAntNickClick, onAntNickKeydown: onAntNickKeydown,
    boardAuthorValue: boardAuthorValue, boardParseAuthor: boardParseAuthor, boardAuthorBadgeHtml: boardAuthorBadgeHtml,
    boardTimeText: boardTimeText, boardDateTimeText: boardDateTimeText, boardCatKey: boardCatKey,
    openBoard: openBoard, closeBoard: closeBoard, isBoardOpen: isBoardOpen, boardHandleBack: boardHandleBack,
    openNoticeBoard: openNoticeBoard, closeNoticeBoard: closeNoticeBoard, isNoticeBoardOpen: isNoticeBoardOpen,
    boardIsNoticeMode: boardIsNoticeMode, boardEl: boardEl, boardActiveModalEl: boardActiveModalEl,
    boardCanWriteNoticeCategory: boardCanWriteNoticeCategory,
    noticeLastSeenId: noticeLastSeenId, noticeSetLastSeenId: noticeSetLastSeenId,
    renderNoticeUnreadBadge: renderNoticeUnreadBadge, refreshNoticeUnreadCount: refreshNoticeUnreadCount,
    markNoticesSeen: markNoticesSeen, noticeUnreadCountFromRows: noticeUnreadCountFromRows,
    getNoticeUnreadState: function () { return JSON.parse(JSON.stringify({ count: noticeUnreadState.count, maxId: noticeUnreadState.maxId, lastSeenId: noticeUnreadState.lastSeenId, loading: !!noticeUnreadState.loading, loadedAt: noticeUnreadState.loadedAt })); },
    // 💬 v2.1.5: 실시간 채팅 (#chatModal · category '실시간채팅')
    BOARD_CHAT_CAT: BOARD_CHAT_CAT, CHAT_LAST_SEEN_KEY: CHAT_LAST_SEEN_KEY, CHAT_POLL_OPEN_MS: CHAT_POLL_OPEN_MS, CHAT_POLL_CLOSED_MS: CHAT_POLL_CLOSED_MS,
    CHAT_FETCH_LIMIT: CHAT_FETCH_LIMIT, CHAT_MAX_LEN: CHAT_MAX_LEN, CHAT_UNREAD_CAP: CHAT_UNREAD_CAP,
    chatIsChatPost: chatIsChatPost, chatLastSeenId: chatLastSeenId, chatSetLastSeenId: chatSetLastSeenId,
    chatBadgeText: chatBadgeText, renderChatUnreadBadge: renderChatUnreadBadge, chatUnreadCountFromRows: chatUnreadCountFromRows,
    refreshChatUnreadCount: refreshChatUnreadCount, markChatSeen: markChatSeen,
    chatOwnerHash: chatOwnerHash, chatIsMyMessage: chatIsMyMessage, chatNormalizeRow: chatNormalizeRow,
    chatMaxId: chatMaxId, findChatMessage: findChatMessage, chatListPath: chatListPath,
    loadChatMessages: loadChatMessages, renderChat: renderChat, chatBodyHtml: chatBodyHtml, chatMessageHtml: chatMessageHtml,
    boardChatTimeText: boardChatTimeText, boardChatDayKey: boardChatDayKey, boardChatDayLabel: boardChatDayLabel,
    openChat: openChat, closeChat: closeChat, isChatOpen: isChatOpen, chatHandleBack: chatHandleBack,
    submitChatMessage: submitChatMessage, chatDeleteMessage: chatDeleteMessage, chatAskDelete: chatAskDelete,
    chatStartOpenPolling: chatStartOpenPolling, chatStopOpenPolling: chatStopOpenPolling,
    chatStartClosedPolling: chatStartClosedPolling, chatStopClosedPolling: chatStopClosedPolling,
    handleChatPhotoFile: handleChatPhotoFile, removeChatPhoto: removeChatPhoto, renderChatPhotoAttach: renderChatPhotoAttach,
    onChatPhotoChange: onChatPhotoChange, openChatPhoto: openChatPhoto, onChatBodyClick: onChatBodyClick, onChatComposerClick: onChatComposerClick,
    getChatStateRef: function () { return chatState; },
    getChatUnreadStateRef: function () { return chatUnreadState; },
    getChatState: function () { return JSON.parse(JSON.stringify({ open: chatState.open, status: chatState.status, error: chatState.error, messages: chatState.messages, loading: !!chatState.loading, sending: !!chatState.sending, errorMsg: chatState.errorMsg, photoAttached: !!chatState.photoData, photoBusy: !!chatState.photoBusy, photoError: chatState.photoError, loadedAt: chatState.loadedAt })); },
    getChatMessages: function () { return JSON.parse(JSON.stringify(chatState.messages)); },
    getChatUnreadState: function () { return JSON.parse(JSON.stringify({ count: chatUnreadState.count, maxId: chatUnreadState.maxId, lastSeenId: chatUnreadState.lastSeenId, loading: !!chatUnreadState.loading, loadedAt: chatUnreadState.loadedAt })); },
    loadBoardPosts: loadBoardPosts, openBoardDetail: openBoardDetail, openBoardWrite: openBoardWrite, boardGoList: boardGoList,
    openBoardEditPost: openBoardEditPost, boardCancelEdit: boardCancelEdit,
    setBoardCat: setBoardCat, setBoardWriteCat: setBoardWriteCat, submitBoardPost: submitBoardPost, submitBoardComment: submitBoardComment,
    likeBoardPost: likeBoardPost, isBoardPostLiked: isBoardPostLiked, boardAskDelete: boardAskDelete, boardConfirmDelete: boardConfirmDelete,
    boardDeleteTarget: boardDeleteTarget,
    // 🏆🐜📊 v2.0.6: 수익률 랭킹 · 다른 개미 프로필 · 공지 상단 고정 · 수익인증 카드
    openRanking: openRanking, closeRanking: closeRanking, isRankOpen: isRankOpen, loadRanking: loadRanking, renderRanking: renderRanking,
    boardRankEntryFromUser: boardRankEntryFromUser, boardBuildRanking: boardBuildRanking, boardRankRowHtml: boardRankRowHtml,
    openOtherAntProfile: openOtherAntProfile, closeOtherAntProfile: closeOtherAntProfile, isOtherAntProfileOpen: isOtherAntProfileOpen,
    renderAntUserProfile: renderAntUserProfile, computeAntStatsForData: computeAntStatsForData, computeAntProfileForData: computeAntProfileForData,
    boardVisiblePosts: boardVisiblePosts, boardWriteCats: boardWriteCats, boardCardHtml: boardCardHtml, boardDetailHtml: boardDetailHtml,
    boardWriteHtml: boardWriteHtml, onRankBodyClick: onRankBodyClick,
    onModalInputChange: onModalInputChange, onModalOkClick: onModalOkClick, onPaperResetClick: onPaperResetClick,
    confirmDialog: confirmDialog, closeModal: closeModal,
    getModalRequireText: function () { return modalRequireText; },
    // ⚔️ v2.0.9: 주간 모의투자 리그 (#weeklyLeagueModal)
    openWeeklyLeague: openWeeklyLeague, closeWeeklyLeague: closeWeeklyLeague, isWeeklyLeagueOpen: isWeeklyLeagueOpen,
    loadWeeklyLeague: loadWeeklyLeague, renderWeeklyLeague: renderWeeklyLeague, onWeeklyLeagueBodyClick: onWeeklyLeagueBodyClick,
    boardWeekStartTs: boardWeekStartTs, boardWeekPeriodText: boardWeekPeriodText, boardKstMonthDay: boardKstMonthDay,
    boardKstWeekday: boardKstWeekday, boardWeeklyEntryFromUser: boardWeeklyEntryFromUser,
    boardBuildWeeklyRanking: boardBuildWeeklyRanking, boardWeeklyRowHtml: boardWeeklyRowHtml,
    getWeeklyLeagueState: function () { return JSON.parse(JSON.stringify({ open: weeklyLeagueState.open, loading: weeklyLeagueState.loading, error: weeklyLeagueState.error, entries: weeklyLeagueState.entries })); },
    boardProfitItems: boardProfitItems, boardProfitMarker: boardProfitMarker, boardParseProfitCard: boardParseProfitCard,
    boardProfitCardHtml: boardProfitCardHtml, toggleBoardProfitAttach: toggleBoardProfitAttach, boardSignedWon: boardSignedWon,
    // 📷 v2.0.9: 자유게시판 사진 첨부 · 크게 보기 · 공지글 좋아요/댓글/삭제 제한
    BOARD_IMG_PREFIX: BOARD_IMG_PREFIX, BOARD_IMG_MARKER_END: BOARD_IMG_MARKER_END, BOARD_IMG_MAX_DIM: BOARD_IMG_MAX_DIM,
    BOARD_IMG_JPEG_QUALITY: BOARD_IMG_JPEG_QUALITY, BOARD_IMG_MAX_INPUT_BYTES: BOARD_IMG_MAX_INPUT_BYTES,
    BOARD_NOTICE_LOCK_MSG: BOARD_NOTICE_LOCK_MSG, BOARD_NOTICE_DELETE_LOCK_MSG: BOARD_NOTICE_DELETE_LOCK_MSG, BOARD_NOTICE_EDIT_LOCK_MSG: BOARD_NOTICE_EDIT_LOCK_MSG,
    getBoardStateRef: function () { return boardState; },
    boardSafeImageDataUrl: boardSafeImageDataUrl, boardImageMarker: boardImageMarker, boardParseImageMarker: boardParseImageMarker,
    boardParseContent: boardParseContent, boardImageTargetSize: boardImageTargetSize, boardCompressImageFile: boardCompressImageFile,
    boardPhotoAttachHtml: boardPhotoAttachHtml, renderBoardPhotoAttach: renderBoardPhotoAttach, handleBoardPhotoFile: handleBoardPhotoFile,
    removeBoardPhoto: removeBoardPhoto, boardCardPhotoHtml: boardCardPhotoHtml, openBoardPhotoViewer: openBoardPhotoViewer,
    closeBoardPhotoViewer: closeBoardPhotoViewer, openBoardDetailPhoto: openBoardDetailPhoto, onBoardBodyChange: onBoardBodyChange,
    getRankState: function () { return rankState; },
    boardCancelDelete: boardCancelDelete, boardGoNickname: boardGoNickname, onBoardBodyClick: onBoardBodyClick, onBoardTabsClick: onBoardTabsClick,
    SEED_MAX_CHARGE: SEED_MAX_CHARGE, SEED_MAX_MSG: SEED_MAX_MSG,   // 💰 v2.0.9: 시드머니 최대 충전 3천만 원
    getBoardState: function () { return JSON.parse(JSON.stringify({ open: boardState.open, mode: boardState.mode, view: boardState.view, cat: boardState.cat, status: boardState.status, error: boardState.error, detailId: boardState.detailId, writeCat: boardState.writeCat, writeError: boardState.writeError, pinPrompt: boardState.pinPrompt, profitAttach: boardState.profitAttach, profitItems: boardState.profitItems, photoAttached: !!boardState.photoData, photoData: boardState.photoData, photoBusy: !!boardState.photoBusy, photoError: boardState.photoError, photoViewerOpen: !!boardState.photoViewerOpen, editingPostId: boardState.editingPostId })); },
    getBoardPosts: function () { return JSON.parse(JSON.stringify(boardState.posts)); },
    getBoardComments: function (id) { return JSON.parse(JSON.stringify(boardCommentsFor(id))); },
    getBoardHtml: function (elId) { var el = document.getElementById(elId); return el ? el.innerHTML : ''; },
    // 🔐 v2.0.5: 로그인 · 회원가입 · 클라우드 저장 · 관리자 대시보드
    AUTH_SUPABASE_URL: AUTH_SUPABASE_URL, AUTH_API_KEY: AUTH_API_KEY, AUTH_USERS_TABLE: AUTH_USERS_TABLE,
    AUTH_SESSION_KEY: AUTH_SESSION_KEY, AUTH_ADMIN_USERNAME: AUTH_ADMIN_USERNAME,
    AUTH_SAVE_DEBOUNCE_MS: AUTH_SAVE_DEBOUNCE_MS, AUTH_HEARTBEAT_MS: AUTH_HEARTBEAT_MS, AUTH_ONLINE_WINDOW_MS: AUTH_ONLINE_WINDOW_MS,
    AUTH_BANNED_MSG: AUTH_BANNED_MSG, AUTH_LOGIN_FAIL_MSG: AUTH_LOGIN_FAIL_MSG,
    authNormalizeUsername: authNormalizeUsername, authValidateUsername: authValidateUsername, authValidateNickname: authValidateNickname,
    authComputeAdmin: authComputeAdmin, authIsAdminSession: authIsAdminSession,
    authReadSession: authReadSession, authWriteSession: authWriteSession, authClearSession: authClearSession,
    authResetLocalAccountState: authResetLocalAccountState, authApplyAppData: authApplyAppData, authReloadLocalState: authReloadLocalState,
    authSwitchLocalAccount: authSwitchLocalAccount, collectAppData: collectAppData, scheduleCloudSave: scheduleCloudSave,
    cloudSaveNow: cloudSaveNow, authTouchNow: authTouchNow, authHeartbeat: authHeartbeat,
    startAuthHeartbeat: startAuthHeartbeat, authStopHeartbeat: authStopHeartbeat,
    authFetchUser: authFetchUser, authLogin: authLogin, authSignup: authSignup,
    submitAuthLogin: submitAuthLogin, submitAuthSignup: submitAuthSignup,
    authVerifySession: authVerifySession, authGateAfterSplash: authGateAfterSplash, authLogout: authLogout,
    authShowScreen: authShowScreen, authHideScreen: authHideScreen, authSetLoginMsg: authSetLoginMsg, authSetSignupMsg: authSetSignupMsg,
    authFetchUsers: authFetchUsers, authToggleBan: authToggleBan, authGenerateTempPassword: authGenerateTempPassword,
    PROTECTED_ACCOUNT_USERNAMES: PROTECTED_ACCOUNT_USERNAMES, PROTECTED_ACCOUNTS_CACHE_KEY: PROTECTED_ACCOUNTS_CACHE_KEY,
    isProtectedAccount: isProtectedAccount, protectedAccountBlockMsg: protectedAccountBlockMsg,
    applyRemoteProtectedAccounts: applyRemoteProtectedAccounts, loadCachedProtectedAccounts: loadCachedProtectedAccounts,
    getRemoteProtectedAccounts: getRemoteProtectedAccounts, getProtectedAccountUsernames: getProtectedAccountUsernames,
    authResetUserPassword: authResetUserPassword, authFindUser: authFindUser,
    antAdminHeaderHtml: antAdminHeaderHtml, antAccountCardHtml: antAccountCardHtml, antAdminDashboardHtml: antAdminDashboardHtml, antAdminUserRowHtml: antAdminUserRowHtml,
    // 👑 v2.0.6: 관리자 대시보드 전용 모달
    openAdminDashboard: openAdminDashboard, closeAdminDashboard: closeAdminDashboard, isAdminDashboardOpen: isAdminDashboardOpen,
    renderAdminDashboardUI: renderAdminDashboardUI, onAdminDashClick: onAdminDashClick,
    // 🎟️ v2.0.6: 회원가입 초대 코드
    authNormalizeInviteCode: authNormalizeInviteCode, authGenerateInviteCode: authGenerateInviteCode,
    authFetchInviteCode: authFetchInviteCode, authSaveInviteCode: authSaveInviteCode, antAdminInviteCardHtml: antAdminInviteCardHtml,
    onAntCloudSaveClick: onAntCloudSaveClick, onAntLogoutClick: onAntLogoutClick, authBindEvents: authBindEvents,
    getAuthState: function () { return JSON.parse(JSON.stringify({ username: authState.username, isAdmin: authState.isAdmin, screen: authState.screen, busy: authState.busy, appData: authState.appData, tempPassword: authState.tempPassword, cloudStatus: authState.cloudStatus, lastSaveAt: authState.lastSaveAt, usersStatus: authState.usersStatus, users: authState.users, heartbeatOn: authState.heartbeatOn, saveTimerPending: authState.saveTimerPending })); },
    // 📰 v2.0.0: 종목별 최신 관련 뉴스 피드 (#secNews)
    DETAIL_NEWS_MAX: DETAIL_NEWS_MAX, fmtDetailNewsDate: fmtDetailNewsDate, parseDetailNews: parseDetailNews,
    renderDetailNews: renderDetailNews, loadDetailNews: loadDetailNews, onDetailNewsClick: onDetailNewsClick,
    getDetailNews: function () { return { code: detailNews.code, name: detailNews.name, status: detailNews.status, items: detailNews.items.slice(), error: detailNews.error }; },
    // 🗓️ v2.0.1: 공모주 일정 (#ipoScheduleModal)
    IPO_SCHEDULE_URL: IPO_SCHEDULE_URL, IPO_SCHEDULE_TTL_MS: IPO_SCHEDULE_TTL_MS,
    IPO_SCHEDULE_TIMEOUT_MS: IPO_SCHEDULE_TIMEOUT_MS, IPO_SCHEDULE_CACHE_KEY: IPO_SCHEDULE_CACHE_KEY,
    normalizeIpoItem: normalizeIpoItem, parseIpoSchedule: parseIpoSchedule,
    fmtIpoDate: fmtIpoDate, fmtIpoDateShort: fmtIpoDateShort, fmtIpoDateRange: fmtIpoDateRange,
    fmtIpoUpdatedAt: fmtIpoUpdatedAt, ipoTodayItems: ipoTodayItems, ipoUpcomingItems: ipoUpcomingItems,
    ipoTodayCardHtml: ipoTodayCardHtml, ipoUpcomingCardHtml: ipoUpcomingCardHtml,
    renderIpoSchedule: renderIpoSchedule, renderDrawerIpoScheduleBadge: renderDrawerIpoScheduleBadge,
    loadIpoSchedule: loadIpoSchedule, refreshIpoSchedule: refreshIpoSchedule, maybeRefreshIpoSchedule: maybeRefreshIpoSchedule,
    isIpoScheduleOpen: isIpoScheduleOpen, openIpoSchedule: openIpoSchedule, closeIpoSchedule: closeIpoSchedule,
    onDrawerIpoScheduleClick: onDrawerIpoScheduleClick, onIpoScheduleBodyClick: onIpoScheduleBodyClick,
    IPO_AI_KEY_MSG: IPO_AI_KEY_MSG, IPO_AI_DISCLAIMER: IPO_AI_DISCLAIMER, IPO_AI_SYSTEM: IPO_AI_SYSTEM,
    ipoItemKey: ipoItemKey, ipoAiInputJson: ipoAiInputJson, ipoAiPayloadForGemini: ipoAiPayloadForGemini,
    parseIpoAiJson: parseIpoAiJson, normalizeIpoAiEval: normalizeIpoAiEval, ipoAiEvalBlockHtml: ipoAiEvalBlockHtml,
    loadIpoAiEval: loadIpoAiEval, ipoAiGoApiKey: ipoAiGoApiKey,
    getIpoAiEvalState: function (key) { return key ? (ipoAiEvalState[key] || null) : JSON.parse(JSON.stringify(ipoAiEvalState)); },
    getIpoScheduleState: function () {
      return { open: ipoScheduleState.open, status: ipoScheduleState.status, loading: ipoScheduleState.loading,
        error: ipoScheduleState.error, updatedAt: ipoScheduleState.updatedAt, fetchedAt: ipoScheduleState.fetchedAt,
        items: ipoScheduleState.items.map(function (it) { return JSON.parse(JSON.stringify(it)); }) };
    },
    isAvgDownOpen: isAvgDownOpen, openAvgDownFromDetail: openAvgDownFromDetail, openAvgDownFromDrawer: openAvgDownFromDrawer,
    openAvgDownModal: openAvgDownModal, closeAvgDownModal: closeAvgDownModal, renderAvgDownModal: renderAvgDownModal,
    updateAvgDownResultsUI: updateAvgDownResultsUI, computeAvgDown: computeAvgDown, setAvgDownMode: setAvgDownMode,
    getAvgDownMode: function () { return avgDownMode; },
    onAvgDownQuickQty: onAvgDownQuickQty, onAvgDownQuickAmt: onAvgDownQuickAmt, onAvgDownPickChange: onAvgDownPickChange,
    applyAvgDownToTrade: applyAvgDownToTrade, onDrawerAvgDownClick: onDrawerAvgDownClick,
    getAvgDownContext: function () { return avgDownContext ? JSON.parse(JSON.stringify(avgDownContext)) : null; },
    getTradeHistoryView: function () { return { open: tradeHistoryOpen, month: tradeHistoryMonth, filter: tradeHistoryFilter }; },
    normalizePaperMarketLabel: normalizePaperMarketLabel,
    onPaperMarketClick: onPaperMarketClick,
    refreshPaperQuotes: refreshPaperQuotes, refreshPaperQuotesIfHeld: refreshPaperQuotesIfHeld,
    onPaperHoldingsClick: onPaperHoldingsClick, openPaperHoldingDetail: openPaperHoldingDetail,
    doPaperTrade: doPaperTrade, executePaperTrade: executePaperTrade,
    normTradePrice: normTradePrice, tradeExecPrice: tradeExecPrice, tradePriceVal: tradePriceVal,
    applyTradeQuickPct: applyTradeQuickPct, applyTradeHeldAll: applyTradeHeldAll, updateTradeUI: updateTradeUI,
    openOrderConfirm: openOrderConfirm, closeOrderConfirm: closeOrderConfirm, isOrderConfirmOpen: isOrderConfirmOpen,
    onSeedClick: onSeedClick, clearPendingCharge: clearPendingCharge, confirmSeedCharge: confirmSeedCharge, onPaperResetClick: onPaperResetClick,
    startSplash: startSplash, dismissSplash: dismissSplash, finishSplash: finishSplash,
    SPLASH_HOLD_MS: SPLASH_HOLD_MS,
    getNativeAlertState: getNativeAlertState, renderAlertUI: renderAlertUI, refreshAlertUI: refreshAlertUI,
    getVoiceGender: function () { return voiceGender; }, setVoiceGender: setVoiceGender,
    loadVoiceGender: loadVoiceGender, renderVoiceGenderUI: renderVoiceGenderUI,
    syncVoiceGenderNative: syncVoiceGenderNative, previewVoiceNative: previewVoiceNative,
    ALERT_VOLUME_KEY: ALERT_VOLUME_KEY, BGM_VOLUME_KEY: BGM_VOLUME_KEY,
    getAlertVolume: function () { return alertVolume; }, setAlertVolume: setAlertVolume,
    getBgmVolume: function () { return bgmVolume; }, setBgmVolume: setBgmVolume,
    loadAlertVolume: loadAlertVolume, loadBgmVolume: loadBgmVolume,
    syncAlertVolumeNative: syncAlertVolumeNative, syncBgmVolumeNative: syncBgmVolumeNative,
    normalizeAlertVolume: normalizeAlertVolume, normalizeBgmVolume: normalizeBgmVolume,
    renderAlertVolumeUI: renderAlertVolumeUI, renderBgmVolumeUI: renderBgmVolumeUI,
    getBgmEnabled: function () { return bgmEnabled; }, setBgmEnabled: setBgmEnabled, toggleBgm: toggleBgm,
    normalizeBgmEnabled: normalizeBgmEnabled, renderBgmUi: renderBgmUi,
    BGM_TRACK_KEY: BGM_TRACK_KEY, BGM_RELAY_KEY: BGM_RELAY_KEY, BGM_TRACKS: BGM_TRACKS,
    getBgmTrack: function () { return bgmTrackIndex; }, getBgmRelay: function () { return bgmRelay; },
    normalizeBgmTrackIndex: normalizeBgmTrackIndex, normalizeBgmRelay: normalizeBgmRelay,
    loadBgmTrackState: loadBgmTrackState, selectBgmTrack: selectBgmTrack, setBgmRelay: setBgmRelay,
    toggleBgmRelay: toggleBgmRelay, nextBgmTrack: nextBgmTrack, renderBgmPicker: renderBgmPicker,
    openBgmPicker: openBgmPicker, closeBgmPicker: closeBgmPicker, isBgmPickerOpen: isBgmPickerOpen,
    bgmTrackLabel: bgmTrackLabel, bgmTrackInfo: bgmTrackInfo,
    GLOBAL_MUTE_KEY: GLOBAL_MUTE_KEY, getGlobalMute: isGlobalMute, isGlobalMute: isGlobalMute,
    normalizeGlobalMute: normalizeGlobalMute, loadGlobalMute: loadGlobalMute, syncGlobalMuteNative: syncGlobalMuteNative,
    renderGlobalMuteUI: renderGlobalMuteUI, setGlobalMute: setGlobalMute, toggleGlobalMute: toggleGlobalMute,
    showTopAlertBanner: showTopAlertBanner, hideTopAlertBanner: hideTopAlertBanner,
    isHelperOpen: isHelperOpen, openHelper: openHelper, closeHelper: closeHelper,
    askHelper: askHelper, helperAnswerFor: helperAnswerFor, helperPaperSummaryText: helperPaperSummaryText,
    submitHelperInput: submitHelperInput, renderHelperMessages: renderHelperMessages,
    getHelperLog: function () { return helperLog.slice(); },
    HELPER_KEY_STORAGE: HELPER_KEY_STORAGE, HELPER_KEY_URL: HELPER_KEY_URL, HELPER_GEMINI_SYSTEM: HELPER_GEMINI_SYSTEM,
    HELPER_APP_MANUAL: HELPER_APP_MANUAL, HELPER_GUIDE_TEXT: HELPER_GUIDE_TEXT, HELPER_API_KEY_GUIDE: HELPER_API_KEY_GUIDE,
    getHelperApiKey: getHelperApiKey, hasHelperApiKey: hasHelperApiKey, normalizeHelperApiKey: normalizeHelperApiKey,
    maskHelperApiKey: maskHelperApiKey, helperModeLabel: helperModeLabel, renderHelperKeyUI: renderHelperKeyUI,
    toggleHelperKeyBox: toggleHelperKeyBox, isHelperKeyBoxOpen: isHelperKeyBoxOpen,
    saveHelperApiKeyFromInput: saveHelperApiKeyFromInput, clearHelperApiKey: clearHelperApiKey,
    openHelperKeyUrl: openHelperKeyUrl, helperGeminiUrl: helperGeminiUrl,
    helperGeminiModelsUrl: helperGeminiModelsUrl, helperVertexUrl: helperVertexUrl,
    helperPickGeminiModel: helperPickGeminiModel, helperGeminiAsk: helperGeminiAsk,
    HELPER_GEMINI_FALLBACK_MODELS: HELPER_GEMINI_FALLBACK_MODELS, helperGeminiVersionUrl: helperGeminiVersionUrl,
    helperPickGeminiModels: helperPickGeminiModels, helperGeminiDirectFallback: helperGeminiDirectFallback,
    helperGeminiErrorDetail: helperGeminiErrorDetail,
    helperGeminiDiscover: helperGeminiDiscover, helperGeminiErrorSummary: helperGeminiErrorSummary,
    helperGeminiErrorMsg: helperGeminiErrorMsg, helperHttpCall: helperHttpCall,
    helperNativeHttpAvailable: helperNativeHttpAvailable,
    getHelperHttpSeq: function () { return nativeHttpSeq; }, HELPER_HTTP_TIMEOUT_MS: HELPER_HTTP_TIMEOUT_MS,
    getPendingNativeHttpCount: function () { return Object.keys(pendingNativeHttp).length; },
    isAcceptedHelperKey: isAcceptedHelperKey,
    getHelperGeminiRoute: function () {
      if (!helperGeminiRoute) return null;
      var r = { kind: helperGeminiRoute.kind, model: helperGeminiRoute.model };
      if (helperGeminiRoute.version) r.version = helperGeminiRoute.version;   // v1.6.3: v1beta1 경로 성공 시
      return r;
    },
    resetHelperGeminiRoute: function () { helperGeminiRoute = null; return true; },
    helperGeminiSystemInstruction: helperGeminiSystemInstruction, helperGeminiContents: helperGeminiContents,
    helperGeminiPayload: helperGeminiPayload, helperGeminiAnswerText: helperGeminiAnswerText,
    helperGeminiErrorText: helperGeminiErrorText, isHelperThinking: function () { return helperPendingCount > 0; },
    getHelperPendingCount: function () { return helperPendingCount; },
    HELPER_TTS_KEY: HELPER_TTS_KEY, isHelperTtsEnabled: function () { return helperTtsEnabled; },
    setHelperTtsEnabled: setHelperTtsEnabled, toggleHelperTts: toggleHelperTts, renderHelperTtsUi: renderHelperTtsUi,
    helperSpeechText: helperSpeechText, speakHelper: speakHelper, stopHelperSpeech: stopHelperSpeech,
    helperVoiceSupported: helperVoiceSupported, startHelperVoiceInput: startHelperVoiceInput,
    onHelperVoiceResult: onHelperVoiceResult, onHelperVoiceError: onHelperVoiceError,
    refreshHangangTemp: refreshHangangTemp, renderHangangTemp: renderHangangTemp, hangangTempText: hangangTempText,
    hangangExtractTemp: hangangExtractTemp, hangangEstimateTemp: hangangEstimateTemp, setHangangTemp: setHangangTemp,
    getHangangTempCache: function () {
      return hangangTempCache ? { temp: hangangTempCache.temp, kind: hangangTempCache.kind, airTemp: hangangTempCache.airTemp, at: hangangTempCache.at } : null;
    },
    HANGANG_MONTH_BASE: HANGANG_MONTH_BASE, HANGANG_CACHE_MS: HANGANG_CACHE_MS,
    HANGANG_TEMP_URLS: HANGANG_TEMP_URLS, HANGANG_WEATHER_URL: HANGANG_WEATHER_URL,
    toggleAlertPanel: toggleAlertPanel, onAlertMarketToggle: onAlertMarketToggle, requestAlertPermission: requestAlertPermission,
    isDrawerOpen: isDrawerOpen, openDrawer: openDrawer, closeDrawer: closeDrawer, toggleDrawer: toggleDrawer,
    renderDrawerState: renderDrawerState, renderDrawerMarket: renderDrawerMarket,
    onDrawerMarketClick: onDrawerMarketClick, onDrawerPaperClick: onDrawerPaperClick,
    setPaperSubTab: setPaperSubTab, getPaperSubTab: function () { return paperSubTab; },
    getPaper: function () { return { cash: paper.cash, principal: paper.principal, holdings: paper.holdings, pendingCharge: pendingCharge, resetArmed: resetArmed }; },
    isPaperResetConfirmOpen: function () { return !!paperResetPending; },
    openDetail: openDetail, closeDetail: closeDetail, showView: showView, setActiveTab: setActiveTab,
    closeTheme: closeTheme, openTheme: openTheme,
    hotThemeUrl: hotThemeUrl, parseHotThemeItems: parseHotThemeItems, sortHotThemeItems: sortHotThemeItems,
    loadHotThemes: loadHotThemes, setHotThemeSort: setHotThemeSort, renderHotThemes: renderHotThemes,
    fmtKrwBig: fmtKrwBig,
    getHotTheme: function () {
      return { sort: hotTheme.sort, status: hotTheme.status, error: hotTheme.error, items: hotTheme.items.slice(), fetchedAt: hotTheme.fetchedAt, cached: Object.keys(hotTheme.cache) };
    },
    getUsHotThemes: function () { return { status: usHotTheme.status, error: usHotTheme.error, themes: usHotTheme.themes.slice(), fetchedAt: usHotTheme.fetchedAt }; },
    US_HOT_THEMES: US_HOT_THEMES, openUsTheme: openUsTheme,
    getThemeReturnTab: function () { return themeReturnTab; },
    resetAncestorScroll: resetAncestorScroll, resetListScroll: resetListScroll, scrollListToPane: scrollListToPane,
    renderAppVersion: renderAppVersion, getAppVersion: function () { return currentAppVersion(); },
    // 🔄 v1.7.3: 인앱 업데이트 (테스트/디버깅용)
    APP_VERSION_CODE: APP_VERSION_CODE, UPDATE_CHECK_URL: UPDATE_CHECK_URL,
    UPDATE_LATEST_API_URL: UPDATE_LATEST_API_URL, UPDATE_FALLBACK_APK_URL: UPDATE_FALLBACK_APK_URL,
    UPDATE_AUTO_DELAY_MS: UPDATE_AUTO_DELAY_MS,
    // ⚡ v2.1.0: OTA 웹 번들 자동 업데이트
    APP_OTA_CODE: APP_OTA_CODE, OTA_REQUIRED_FILES: OTA_REQUIRED_FILES,
    getLocalOtaInfo: getLocalOtaInfo, validateOtaFiles: validateOtaFiles, isOtaNewer: isOtaNewer,
    requestOtaCheck: requestOtaCheck, onOtaReady: onOtaReady, applyOtaNow: applyOtaNow,
    dismissOtaReady: dismissOtaReady, renderOtaReadyBanner: renderOtaReadyBanner,
    otaReadyBannerText: otaReadyBannerText, hasOtaBridge: hasOtaBridge,
    getOtaState: function () {
      return { ready: otaState.ready, version: otaState.version, otaCode: otaState.otaCode, checking: otaState.checking,
        dismissed: otaState.dismissed, available: otaState.available, remoteOtaCode: otaState.remoteOtaCode,
        remoteVersion: otaState.remoteVersion };
    },
    pickNewerUpdate: pickNewerUpdate,
    // 📢 v1.8.0: 업데이트 공지 모달
    APP_RELEASE_NOTES: APP_RELEASE_NOTES, isReleaseNotesOpen: isReleaseNotesOpen,
    renderReleaseNotes: renderReleaseNotes, openReleaseNotes: openReleaseNotes, closeReleaseNotes: closeReleaseNotes,
    // ⏳ v1.8.0: 예약 주문
    PAPER_ORDERS_KEY: PAPER_ORDERS_KEY, getPendingOrders: function () { return pendingOrders.map(function (o) { return JSON.parse(JSON.stringify(o)); }); },
    loadPendingOrders: loadPendingOrders, savePendingOrders: savePendingOrders, normalizePendingOrder: normalizePendingOrder,
    registerPendingOrder: registerPendingOrder, cancelPendingOrder: cancelPendingOrder,
    pendingOrderConditionMet: pendingOrderConditionMet, pendingOrderConditionText: pendingOrderConditionText,
    pendingOrderRowHtml: pendingOrderRowHtml, pendingOrdersForCode: pendingOrdersForCode, renderPendingOrders: renderPendingOrders,
    // ✏️ v2.1.5: 예약 주문 수정 (#orderEditModal)
    findPendingOrder: findPendingOrder, isOrderEditOpen: isOrderEditOpen, orderEditRate: orderEditRate,
    orderEditNormalizePrice: orderEditNormalizePrice, orderEditNormalizeQty: orderEditNormalizeQty,
    validatePendingOrderEdit: validatePendingOrderEdit, updatePendingOrder: updatePendingOrder,
    orderEditBodyHtml: orderEditBodyHtml, renderOrderEditModal: renderOrderEditModal, updateOrderEditPreview: updateOrderEditPreview,
    openPendingOrderEdit: openPendingOrderEdit, closePendingOrderEdit: closePendingOrderEdit, submitPendingOrderEdit: submitPendingOrderEdit,
    getOrderEditState: function () { return JSON.parse(JSON.stringify({ open: orderEditState.open, id: orderEditState.id, error: orderEditState.error, priceInput: orderEditState.priceInput, qtyInput: orderEditState.qtyInput })); },
    checkPendingOrders: checkPendingOrders, executeReservedOrder: executeReservedOrder,
    getOrderMode: function () { return orderMode; }, setOrderMode: setOrderMode, renderTradeModeUI: renderTradeModeUI,
    getSellReserveKind: function () { return sellReserveKind; }, setSellReserveKind: setSellReserveKind,
    reservedBuyCashKrw: reservedBuyCashKrw, reservedSellQty: reservedSellQty,
    notifyPaperTrade: notifyPaperTrade,
    // 🔔 v1.8.0: 관심종목 급등락(±5%) · 목표가 알림
    ALERT_SURGE_KEY: ALERT_SURGE_KEY, PRICE_ALERTS_KEY: PRICE_ALERTS_KEY, SURGE_ALERT_THRESHOLD: SURGE_ALERT_THRESHOLD,
    normalizeSurgeAlert: normalizeSurgeAlert, loadSurgeAlertSetting: loadSurgeAlertSetting,
    isSurgeAlertEnabled: function () { return !!surgeAlertEnabled; }, setSurgeAlertEnabled: setSurgeAlertEnabled,
    toggleSurgeAlert: toggleSurgeAlert, renderSurgeAlertUI: renderSurgeAlertUI,
    loadPriceAlerts: loadPriceAlerts, savePriceAlerts: savePriceAlerts, getPriceAlert: getPriceAlert,
    renderPriceAlertUI: renderPriceAlertUI, setPriceAlertFromUI: setPriceAlertFromUI, clearPriceAlertFromUI: clearPriceAlertFromUI,
    getPriceAlerts: function () { return JSON.parse(JSON.stringify(priceAlerts)); },
    checkPriceAlerts: checkPriceAlerts, notifyPriceAlertNative: notifyPriceAlertNative,
    getSurgeAlertSent: function () { return JSON.parse(JSON.stringify(surgeAlertSent)); },
    getPriceAlertSent: function () { return JSON.parse(JSON.stringify(priceAlertSent)); },
    indexStatusBadgeText: indexStatusBadgeText, indexStatusBadgeHtml: indexStatusBadgeHtml, renderIndexBar: renderIndexBar,
    getLocalVersionInfo: getLocalVersionInfo, parseVersionNameParts: parseVersionNameParts,
    compareVersionNames: compareVersionNames, isUpdateNewer: isUpdateNewer,
    updateNotesLines: updateNotesLines, parseUpdateVersionJson: parseUpdateVersionJson,
    parseLatestReleaseJson: parseLatestReleaseJson, fetchUpdateCandidate: fetchUpdateCandidate,
    checkForAppUpdate: checkForAppUpdate, scheduleAutoUpdateCheck: scheduleAutoUpdateCheck,
    showUpdateModal: showUpdateModal, closeUpdateModal: closeUpdateModal, isUpdateModalOpen: isUpdateModalOpen,
    startApkUpdate: startApkUpdate, onApkDownloadProgress: onApkDownloadProgress,
    setUpdateProgressUI: setUpdateProgressUI, setUpdateMsg: setUpdateMsg,
    onDrawerUpdateClick: onDrawerUpdateClick, renderUpdateDrawerSummary: renderUpdateDrawerSummary,
    getUpdateState: function () {
      return {
        status: updateState.status, error: updateState.error, progress: updateState.progress,
        available: updateState.available, checkedAt: updateState.checkedAt,
        dismissedVersion: updateState.dismissedVersion, message: updateState.message || '',
        remote: updateState.remote ? JSON.parse(JSON.stringify(updateState.remote)) : null,
        local: updateState.local ? JSON.parse(JSON.stringify(updateState.local)) : null,
        info: updateInfo ? JSON.parse(JSON.stringify(updateInfo)) : null,
        modalOpen: updateModalOpen, downloading: updateDownloading,
        otaAvailable: !!updateState.otaAvailable,
        ota: updateState.ota ? JSON.parse(JSON.stringify(updateState.ota)) : null,
        otaReady: !!updateState.otaReady, otaReadyVersion: updateState.otaReadyVersion || ''
      };
    },
    applyColorTheme: applyColorTheme, toggleColorTheme: toggleColorTheme, isLightTheme: isLightTheme, renderDrawerTheme: renderDrawerTheme,
    // ⚙️ v1.6.8: 차트 설정 · 지표 계산 · 차트 보기 범위 (테스트/디버깅용)
    CHART_SETTINGS_KEY: CHART_SETTINGS_KEY, CHART_SETTING_DEFS: CHART_SETTING_DEFS,
    chartSettingDefs: function () { return CHART_SETTING_DEFS; },
    defaultChartSettings: defaultChartSettings, normalizeChartSettings: normalizeChartSettings,
    loadChartSettings: loadChartSettings, saveChartSettings: saveChartSettings, getChartSettings: getChartSettings,
    setChartSettings: setChartSettings, applyChartSettings: applyChartSettings, isChartSettingOn: isChartSettingOn,
    openChartSettings: openChartSettings, closeChartSettings: closeChartSettings, isChartSettingsOpen: isChartSettingsOpen,
    renderChartSettingsModal: renderChartSettingsModal, setChartSettingsTab: setChartSettingsTab,
    getChartSettingsTab: getChartSettingsTab, getChartSettingsPending: getChartSettingsPending,
    toggleChartSettingPending: toggleChartSettingPending, toggleChartSettingInfo: toggleChartSettingInfo,
    resetChartSettingsPending: resetChartSettingsPending, confirmChartSettings: confirmChartSettings,
    renderChartControlsVisibility: renderChartControlsVisibility,
    calcEnvelope: calcEnvelope, calcIchimoku: calcIchimoku, calcPSAR: calcPSAR, calcOBV: calcOBV,
    calcStochastic: calcStochastic, calcCCI: calcCCI, calcDMI: calcDMI, calcWilliamsR: calcWilliamsR,
    calcVolumeProfile: calcVolumeProfile, computeChartIndicators: computeChartIndicators,
    kstTimeParts: kstTimeParts, etTimeParts: etTimeParts, isUsEasternDst: isUsEasternDst,
    isMarketWeekend: isMarketWeekend, marketState: marketState, updateHeaderStatus: updateHeaderStatus,
    isoTimeMs: isoTimeMs, isKrAfterMarketOpen: isKrAfterMarketOpen, isKrRegularLive: isKrRegularLive,
    quoteOverInfo: quoteOverInfo, resolveQuoteSession: resolveQuoteSession,
    marketSessionInfo: marketSessionInfo, chartCountdownInfo: chartCountdownInfo,
    chartZoomBy: chartZoomBy, chartZoomIn: chartZoomIn, chartZoomOut: chartZoomOut,
    chartZoomAt: chartZoomAt, chartDefaultView: chartDefaultView,
    chartPanBy: chartPanBy, chartShiftLeft: chartShiftLeft, chartShiftRight: chartShiftRight, chartResetView: chartResetView,
    getChartCross: function () { return chartState ? chartState.cross : null; },
    findCandleIndexForTrade: findCandleIndexForTrade, chartTradeMarkers: chartTradeMarkers,
    drawChart: drawChart, prepareChart: prepareChart,
    fmtAxisDate: fmtAxisDate, fmtCrossDate: fmtCrossDate,
    setChartNowOverride: function (ms) { if (chartState) chartState.nowOverride = ms == null ? null : Number(ms); return !!chartState; },
    getChartView: function () {
      if (!chartState) return null;
      return { code: chartState.code, tf: chartState.tf, start: chartState.start, end: chartState.end, total: chartState.candles.length, line: !!chartState.line };
    },
    getChartRenderInfo: function () { return chartState && chartState.renderInfo ? JSON.parse(JSON.stringify(chartState.renderInfo)) : null; },
    refreshDetailFast: refreshDetailFast, refreshOrderbookQuiet: refreshOrderbookQuiet, refreshMinuteChartQuiet: refreshMinuteChartQuiet,
    refreshQuotes: refreshQuotes, refreshIndices: refreshIndices, refreshPaperQuotes: refreshPaperQuotes,
    notifyBgmReady: notifyBgmReady,
    QUOTE_INTERVAL_MS: QUOTE_INTERVAL_MS, DETAIL_REFRESH_INTERVAL_MS: DETAIL_REFRESH_INTERVAL_MS,
    PAPER_SUMMARY_INTERVAL_MS: PAPER_SUMMARY_INTERVAL_MS, PICKS_INTERVAL_MS: PICKS_INTERVAL_MS,
    NEWS_INTERVAL_MS: NEWS_INTERVAL_MS, GAINERS_TTL_MS: GAINERS_TTL_MS, MINUTE_TTL_MS: MINUTE_TTL_MS,
    switchMarket: switchMarket, getMarket: function () { return currentMarket; },
    getFxRate: function () { return fxCache.rate; },
    getWatchlist: function () { return watchlist; },
    getLosers: function () { return { KOSPI: losers.KOSPI, KOSDAQ: losers.KOSDAQ, US: losers.US, fetchedAt: losers.fetchedAt, loading: losers.loading, error: losers.error }; },
    loadLosers: loadLosers, renderLosers: renderLosers,
    getPicks: function () {
      return { items: picks.items, status: picks.status, error: picks.error, fetchedAt: picks.fetchedAt, updated: picks.updated };
    },
    getNews: function () {
      return { items: news.items, status: news.status, error: news.error, fetchedAt: news.fetchedAt, expanded: news.expanded };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
