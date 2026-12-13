const express=require("express");
const path=require("path");
const fs=require("fs");
const crypto=require("crypto");
const {normalizeNewsPost,validateNewsInput,publishedNews,slugify}=require("./public/news.js");

const app=express();
const PORT=process.env.PORT||3000;
const BASE="https://bugunaltin.com";
const PUBLIC=path.join(__dirname,"public");
const DATA_DIR=process.env.DATA_DIR?path.resolve(process.env.DATA_DIR):path.join(__dirname,"data");
const CONFIG_FILE=path.join(DATA_DIR,"site-config.json");
const UPLOADS=path.join(PUBLIC,"uploads");


const SEO_POSTS_FILE=path.join(DATA_DIR,"seo-posts.json");
const SEO_HISTORY_FILE=path.join(DATA_DIR,"seo-history.json");
const SEO_CONTENT_MAX_POSTS=Math.max(60,Number(process.env.SEO_MAX_POSTS)||500);
const SEO_AUTO_DEFAULT=String(process.env.SEO_AUTO_CONTENT||"true").toLowerCase()!=="false";
const AI_SEO_ENABLED=String(process.env.AI_SEO_ENABLED||"true").toLowerCase()!=="false";
const AI_SEO_MODEL=String(process.env.OPENAI_SEO_MODEL||"gpt-5.4-mini").trim();
const AI_SEO_FALLBACK_MODEL=String(process.env.OPENAI_SEO_FALLBACK_MODEL||"gpt-5.4-nano").trim();
const OPENAI_RESPONSES_URL="https://api.openai.com/v1/responses";

function loadSeoPosts(){
  try{
    const rows=JSON.parse(fs.readFileSync(SEO_POSTS_FILE,"utf8"));
    return Array.isArray(rows)?rows:[];
  }catch{return []}
}
function saveSeoPosts(rows){
  try{
    fs.writeFileSync(SEO_POSTS_FILE,JSON.stringify(rows.slice(-SEO_CONTENT_MAX_POSTS),null,2),"utf8");
  }catch(error){console.error("SEO posts save:",String(error?.message||error))}
}
function loadSeoHistory(){
  try{const rows=JSON.parse(fs.readFileSync(SEO_HISTORY_FILE,"utf8"));return Array.isArray(rows)?rows:[]}catch{return []}
}
function saveSeoHistory(rows){
  try{fs.writeFileSync(SEO_HISTORY_FILE,JSON.stringify(rows.slice(-300),null,2),"utf8")}catch(error){console.error("SEO history save:",String(error?.message||error))}
}
function snapshotSeoPost(post,reason="update"){
  if(!post)return;const rows=loadSeoHistory();rows.push({historyId:crypto.randomUUID(),postId:post.id,reason,savedAt:new Date().toISOString(),post:clone(post)});saveSeoHistory(rows);
}
function trDateParts(date=new Date()){
  const parts=new Intl.DateTimeFormat("tr-TR",{
    timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",hour12:false
  }).formatToParts(date);
  return Object.fromEntries(parts.map(x=>[x.type,x.value]));
}
function trDayKey(date=new Date()){
  const p=trDateParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}
function trHour(date=new Date()){return Number(trDateParts(date).hour||0)}
function slotForHour(hour){
  if(hour>=6&&hour<11)return "sabah";
  if(hour>=11&&hour<16)return "oglen";
  if(hour>=16&&hour<21)return "aksam";
  return "gece";
}
function slotTitle(slot){
  return {sabah:"Güne Başlarken",oglen:"Öğle Güncellemesi",aksam:"Akşam Altın Özeti",gece:"Günün Kapanış Özeti"}[slot]||"Altın Piyasası";
}
function postSlug(dayKey,slot){return `${dayKey}-${slot}-altin-piyasasi`}
function moneyTR(n){
  return Number(n||0).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2});
}
function pctText(n){
  const v=Number(n||0);
  return `${v>0?"+":""}${v.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})}%`;
}
function buildSeoPostFromGold(data,slot,now=new Date()){
  if(!data||!Array.isArray(data.prices)||!data.prices.length)return null;
  const dayKey=trDayKey(now);
  const byKey=Object.fromEntries(data.prices.map(p=>[p.key,p]));
  const gram=byKey.gram,ceyrek=byKey.ceyrek,yarim=byKey.yarim,tam=byKey.tam,bilezik=byKey.bilezik22;
  if(!gram||!ceyrek)return null;

  const titleMap={
    sabah:`Altın Fiyatlarında Güne Başlangıç: Gram ${moneyTR(gram.sell)} TL`,
    oglen:`Gram ve Çeyrek Altında Öğle Saatlerinde Son Durum`,
    aksam:`Altın Fiyatlarında Akşam Özeti: Gram ve Çeyrek Kaç TL?`,
    gece:`Günün Altın Piyasası Özeti: Gram Altın ${moneyTR(gram.sell)} TL`
  };
  const descMap={
    sabah:`${dayKey} sabahında gram altın ${moneyTR(gram.sell)} TL, çeyrek altın ${moneyTR(ceyrek.sell)} TL satış seviyesinde. Güncel altın fiyatları ve piyasa özeti.`,
    oglen:`Öğle saatlerinde gram altın ${moneyTR(gram.sell)} TL, çeyrek altın ${moneyTR(ceyrek.sell)} TL. Gün içi altın fiyatları tek sayfada.`,
    aksam:`Akşam saatlerinde gram, çeyrek, yarım ve tam altın fiyatlarında son durum. Gram altın satış ${moneyTR(gram.sell)} TL.`,
    gece:`Günün kapanışında gram altın ${moneyTR(gram.sell)} TL, çeyrek altın ${moneyTR(ceyrek.sell)} TL seviyesinde. Gün sonu altın özeti.`
  };

  const introMap={
    sabah:"Yeni güne altın fiyatlarıyla başlanırken gram ve çeyrek altın yatırımcıların en çok takip ettiği kalemler arasında yer alıyor.",
    oglen:"Günün ilk yarısı geride kalırken gram ve çeyrek altında alış-satış seviyeleri yeniden yakından izleniyor.",
    aksam:"Piyasalarda günün son bölümüne girilirken altın fiyatlarında oluşan alış-satış seviyeleri dikkat çekiyor.",
    gece:"Günün sonunda altın piyasasında gram, çeyrek ve diğer temel ürünlerde oluşan fiyatlar öne çıkıyor."
  };

  const rows=[
    gram&&`Gram Altın: alış ${moneyTR(gram.buy)} TL, satış ${moneyTR(gram.sell)} TL`,
    ceyrek&&`Çeyrek Altın: alış ${moneyTR(ceyrek.buy)} TL, satış ${moneyTR(ceyrek.sell)} TL`,
    yarim&&`Yarım Altın: alış ${moneyTR(yarim.buy)} TL, satış ${moneyTR(yarim.sell)} TL`,
    tam&&`Tam Altın: alış ${moneyTR(tam.buy)} TL, satış ${moneyTR(tam.sell)} TL`,
    bilezik&&`22 Ayar Bilezik: alış ${moneyTR(bilezik.buy)} TL, satış ${moneyTR(bilezik.sell)} TL`
  ].filter(Boolean);

  const body=[
    introMap[slot],
    `Bugün Altın canlı veri ekranında gram altının satış fiyatı ${moneyTR(gram.sell)} TL, çeyrek altının satış fiyatı ${moneyTR(ceyrek.sell)} TL olarak görüntüleniyor.`,
    rows.join(" • "),
    "Altın fiyatları gün içinde ons altın, döviz kuru ve piyasa likiditesindeki değişimlere bağlı olarak hareket edebilir. Fiziki kuyumcu fiyatlarında işçilik ve alış-satış makası nedeniyle farklılık görülebilir.",
    "Şehir bazlı fiyatları görmek için Bugün Altın şehir sayfalarını, farklı altın türlerinin güncel değerleri için gram altın ve çeyrek altın sayfalarını kullanabilirsiniz."
  ];

  return {
    id:`${dayKey}-${slot}`,
    slug:postSlug(dayKey,slot),
    slot,dayKey,
    title:titleMap[slot],
    description:descMap[slot],
    body,
    sourceName:data.sourceName||"Harem Altın",
    sourceUrl:data.sourceUrl||"",
    publishedAt:now.toISOString(),
    updatedAt:data.fetchedAt||data.updatedAt||now.toISOString(),
    prices:{gram,ceyrek,yarim,tam,bilezik22:bilezik}
  };
}

function openAiText(json){
  if(typeof json?.output_text==="string"&&json.output_text.trim())return json.output_text.trim();
  const out=[];
  for(const item of json?.output||[])for(const c of item?.content||[]){
    if(typeof c?.text==="string")out.push(c.text);
    else if(typeof c?.text?.value==="string")out.push(c.text.value);
  }
  return out.join("\n").trim();
}
function cleanJsonText(text){
  let s=String(text||"").trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"").trim();
  const a=s.indexOf("{"),b=s.lastIndexOf("}");
  return a>=0&&b>a?s.slice(a,b+1):s;
}
function validAiPost(x,base){
  if(!x||typeof x!=="object")return null;
  const title=String(x.title||"").trim().slice(0,150);
  const description=String(x.description||"").trim().slice(0,300);
  const body=Array.isArray(x.body)?x.body.map(v=>String(v||"").trim()).filter(Boolean).slice(0,10):[];
  if(title.length<20||description.length<50||body.length<5||body.join(" ").length<1200)return null;
  return {...base,title,description,body,aiGenerated:true,aiModel:AI_SEO_MODEL};
}
async function enhanceSeoPostWithAI(base,live){
  const key=String(process.env.OPENAI_API_KEY||process.env.OPENAI_KEY||"").trim();
  if(!AI_SEO_ENABLED||!base)return {...base,aiGenerated:false,aiError:!AI_SEO_ENABLED?"ai_disabled":"ai_base_missing"};
  if(!key)return {...base,aiGenerated:false,aiError:"OPENAI_API_KEY eksik"};
  const instructions=[
    "Bugün Altın adlı Türkçe finans sitesinin editörüsün.",
    "Yalnız verilen canlı fiyat verilerini kullan; haber, sebep, Fed kararı, siyasi gelişme veya piyasa nedeni uydurma.",
    "Finansal tavsiye verme.",
    "Çıktı yalnız geçerli JSON olsun.",
    'Biçim: {"title":"...","description":"...","body":["p1","p2","p3","p4","p5","p6"]}',
    "Başlık 45-75 karakter, description 120-160 karakter, toplam metin 400-700 kelime olsun.",
    "Body mutlaka en az 6 ayrı paragraf içersin.",
    "Gram, çeyrek ve mevcut diğer altın fiyatlarını doğal biçimde geçir.",
    "Alış-satış farkı ve kuyumcu işçiliği konusunda açıklayıcı ol.",
    "Son bölümde verilerin bilgilendirme amaçlı olduğunu belirt."
  ].join("\n");
  const input=JSON.stringify({tarih:base.dayKey,zaman:slotTitle(base.slot),kaynak:live?.sourceName,fiyatlar:live?.prices||[]});

  async function callModel(model){
    const r=await fetch(OPENAI_RESPONSES_URL,{method:"POST",headers:{
      Authorization:`Bearer ${key}`,"Content-Type":"application/json","User-Agent":"BugunAltin.com/1.0"
    },body:JSON.stringify({model,instructions,input,max_output_tokens:2600}),signal:AbortSignal.timeout(60000)});
    const raw=await r.text();
    let data={};try{data=raw?JSON.parse(raw):{}}catch{}
    if(!r.ok){
      const detail=String(data?.error?.message||data?.message||raw||`HTTP ${r.status}`).replace(/\s+/g," ").slice(0,260);
      const err=new Error(`OpenAI ${r.status}: ${detail}`);err.status=r.status;throw err;
    }
    const txt=openAiText(data);
    if(!txt)throw new Error("OpenAI boş yanıt döndürdü");
    let parsed;try{parsed=JSON.parse(cleanJsonText(txt))}catch{throw new Error("OpenAI JSON çıktısı okunamadı")}
    const valid=validAiPost(parsed,base);
    if(!valid)throw new Error("OpenAI içeriği SEO doğrulamasından geçmedi");
    return {...valid,aiModel:model,aiError:null};
  }

  const models=[...new Set([AI_SEO_MODEL,AI_SEO_FALLBACK_MODEL].filter(Boolean))];
  let lastError=null;
  for(const model of models){
    try{return await callModel(model)}catch(error){lastError=error;console.error(`AI SEO (${model}):`,String(error?.message||error))}
  }
  return {...base,aiGenerated:false,aiModel:models[0]||AI_SEO_MODEL,aiError:String(lastError?.message||"AI çağrısı başarısız").slice(0,260)};
}
async function persistSeoPostsToGithub(rows){
  if(String(process.env.SEO_GITHUB_PERSIST||"true").toLowerCase()==="false")return false;
  try{return await githubPut("data/seo-posts.json",Buffer.from(JSON.stringify(rows.slice(-SEO_CONTENT_MAX_POSTS),null,2)),"Otomatik SEO içeriğini güncelle")}
  catch(error){console.error("SEO GitHub persist:",String(error?.message||error));return false}
}
async function persistSeoHistoryToGithub(){
  if(String(process.env.SEO_GITHUB_PERSIST||"true").toLowerCase()==="false")return false;
  try{return await githubPut("data/seo-history.json",Buffer.from(JSON.stringify(loadSeoHistory().slice(-300),null,2)),"SEO düzenleme geçmişini güncelle")}
  catch(error){console.error("SEO history GitHub persist:",String(error?.message||error));return false}
}

async function ensureSeoPost(slot,force=false){
  if(!force&&!seoAutomationEnabled())return null;
  const now=new Date(),dayKey=trDayKey(now),id=`${dayKey}-${slot}`;
  const posts=loadSeoPosts(),existing=posts.find(p=>p.id===id);
  if(existing&&!force)return existing;
  if(existing&&force)snapshotSeoPost(existing,"ai-regenerate");
  let live=await fetchHaremGold(force);
  if(!live)live=await fetchCentralGold(force);
  const base=buildSeoPostFromGold(live,slot,now);
  if(!base)return null;
  const post=await enhanceSeoPostWithAI(base,live);
  const filtered=posts.filter(p=>p.id!==id);filtered.push(post);
  saveSeoPosts(filtered);
  await persistSeoPostsToGithub(filtered);
  return post;
}
async function runSeoScheduler(){
  if(!seoAutomationEnabled())return;
  const slot=slotForHour(trHour(new Date()));
  try{await ensureSeoPost(slot,false)}catch(error){console.error("SEO scheduler:",String(error?.message||error))}
}
function categoryTitle(category){return {altin:"Altın",doviz:"Döviz",borsa:"Borsa",kripto:"Kripto",ekonomi:"Ekonomi"}[category]||"Ekonomi"}
function renderNewsPost(rawPost,legacyPath=false){
  if(!rawPost)return null;
  const post=normalizeNewsPost(rawPost);
  if(post.status!=="published")return null;
  const canonical=`${BASE}/haberler/${post.slug}`;
  const title=`${post.title} | Bugün Altın`;
  const bodyHtml=post.body.map((p,i)=>i===2?`<p class="market-line">${esc(p)}</p>`:`<p>${esc(p)}</p>`).join("");
  const source=/^https?:\/\//i.test(post.sourceUrl)?`<a href="${esc(post.sourceUrl)}" rel="nofollow noopener" target="_blank">${esc(post.sourceName)}</a>`:esc(post.sourceName);
  const image=post.image&&post.image.startsWith("/")?`<img class="article-cover" src="${esc(post.image)}" alt="${esc(post.title)}">`:"";
  const article=`<article class="seo-article">
    <span class="kicker">${esc(categoryTitle(post.category).toLocaleUpperCase("tr-TR"))}</span>
    <h1>${esc(post.title)}</h1>
    <p class="article-meta">${new Date(post.publishedAt).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"})} • Kaynak: ${source}</p>
    ${image}
    ${bodyHtml}
    <div class="article-links">
      <a href="/gram-altin">Gram Altın</a>
      <a href="/ceyrek-altin">Çeyrek Altın</a>
      <a href="/istanbul-altin-fiyatlari">İstanbul Altın Fiyatları</a>
      <a href="/sakarya-altin-fiyatlari">Sakarya Altın Fiyatları</a>
    </div>
  </article>`;
  const schema=JSON.stringify({"@context":"https://schema.org","@type":"NewsArticle",
    headline:post.title,description:post.description,datePublished:post.publishedAt,dateModified:post.updatedAt,
    mainEntityOfPage:canonical,author:{"@type":"Organization","name":"Bugün Altın"},
    publisher:{"@type":"Organization","name":"Bugün Altın"}});
  return renderTemplate({title,desc:post.description,canonical,schema,seoContent:article});
}
function newsCards(posts,limit=80){
  return publishedNews(posts).slice(0,limit).map(p=>`<a class="news-card" href="/haberler/${p.slug}">
    ${p.image&&p.image.startsWith("/")?`<img src="${esc(p.image)}" alt="">`:""}
    <span>${esc(categoryTitle(p.category))}</span><h2>${esc(p.title)}</h2>
    <p>${esc(p.description)}</p><small>${new Date(p.publishedAt).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"})}</small>
  </a>`).join("")
}
function renderNewsIndex(category=""){
  const all=publishedNews(loadSeoPosts());
  const posts=category?all.filter(p=>p.category===category):all;
  const filters=["","altin","doviz","borsa","kripto","ekonomi"].map(x=>`<a class="news-filter${x===category?" active":""}" href="/haberler${x?`?kategori=${x}`:""}">${x?categoryTitle(x):"Tümü"}</a>`).join("");
  const cards=newsCards(posts);
  return renderTemplate({
    title:"Ekonomi ve Yatırım Haberleri | Bugün Altın",
    desc:"Altın, döviz, borsa, kripto ve ekonomi gündemindeki gelişmeleri yatırımcı odaklı içeriklerle takip edin.",
    canonical:`${BASE}/haberler${category?`?kategori=${category}`:""}`,
    schema:JSON.stringify({"@context":"https://schema.org","@type":"CollectionPage","name":"Ekonomi ve Yatırım Haberleri","url":`${BASE}/haberler`}),
    seoContent:`<div class="seo-copy"><span class="kicker">YATIRIMCI GÜNDEMİ</span><h1>Ekonomi ve Yatırım Haberleri</h1><p>Altın, döviz, borsa, kripto ve ekonomide öne çıkan gelişmeler.</p><div class="news-filters">${filters}</div><div class="news-grid">${cards||"<p>Bu kategoride henüz yayınlanmış haber bulunmuyor.</p>"}</div></div>`
  });
}
function renderSeoPost(post){return renderNewsPost(post,true)}
function renderSeoIndex(){return renderNewsIndex("altin")}
function renderHomeNewsSection(){
  const cards=newsCards(loadSeoPosts(),6);
  if(!cards)return "";
  return `<section class="home-news"><div class="section-title-row"><div><span class="kicker">YATIRIMCI GÜNDEMİ</span><h2>Ekonomi ve Yatırım Haberleri</h2></div><a class="secondary-link" href="/haberler">Tüm haberler →</a></div><div class="news-grid">${cards}</div></section>`;
}

const CITY_SOURCE_FILE=path.join(DATA_DIR,"city-source-registry.json");
function loadCitySourceRegistry(){
  try{return JSON.parse(fs.readFileSync(CITY_SOURCE_FILE,"utf8"))}
  catch{return {}}
}
let citySourceRegistry=loadCitySourceRegistry();


const CITIES={adana:"Adana",adiyaman:"Adıyaman",afyonkarahisar:"Afyonkarahisar",agri:"Ağrı",amasya:"Amasya",ankara:"Ankara",antalya:"Antalya",artvin:"Artvin",aydin:"Aydın",balikesir:"Balıkesir",bilecik:"Bilecik",bingol:"Bingöl",bitlis:"Bitlis",bolu:"Bolu",burdur:"Burdur",bursa:"Bursa",canakkale:"Çanakkale",cankiri:"Çankırı",corum:"Çorum",denizli:"Denizli",diyarbakir:"Diyarbakır",edirne:"Edirne",elazig:"Elazığ",erzincan:"Erzincan",erzurum:"Erzurum",eskisehir:"Eskişehir",gaziantep:"Gaziantep",giresun:"Giresun",gumushane:"Gümüşhane",hakkari:"Hakkari",hatay:"Hatay",isparta:"Isparta",mersin:"Mersin",istanbul:"İstanbul",izmir:"İzmir",kars:"Kars",kastamonu:"Kastamonu",kayseri:"Kayseri",kirklareli:"Kırklareli",kirsehir:"Kırşehir",kocaeli:"Kocaeli",konya:"Konya",kutahya:"Kütahya",malatya:"Malatya",manisa:"Manisa",kahramanmaras:"Kahramanmaraş",mardin:"Mardin",mugla:"Muğla",mus:"Muş",nevsehir:"Nevşehir",nigde:"Niğde",ordu:"Ordu",rize:"Rize",sakarya:"Sakarya",samsun:"Samsun",siirt:"Siirt",sinop:"Sinop",sivas:"Sivas",tekirdag:"Tekirdağ",tokat:"Tokat",trabzon:"Trabzon",tunceli:"Tunceli",sanliurfa:"Şanlıurfa",usak:"Uşak",van:"Van",yozgat:"Yozgat",zonguldak:"Zonguldak",aksaray:"Aksaray",bayburt:"Bayburt",karaman:"Karaman",kirikkale:"Kırıkkale",batman:"Batman",sirnak:"Şırnak",bartin:"Bartın",ardahan:"Ardahan",igdir:"Iğdır",yalova:"Yalova",karabuk:"Karabük",kilis:"Kilis",osmaniye:"Osmaniye",duzce:"Düzce"};
const CENTERS={adana:[37,35.3213],adiyaman:[37.7648,38.2786],afyonkarahisar:[38.7507,30.5567],agri:[39.7191,43.0503],amasya:[40.6499,35.8353],ankara:[39.9334,32.8597],antalya:[36.8969,30.7133],artvin:[41.1828,41.8183],aydin:[37.856,27.8416],balikesir:[39.6484,27.8826],bilecik:[40.1426,29.9793],bingol:[38.8854,40.498],bitlis:[38.4006,42.1095],bolu:[40.735,31.6061],burdur:[37.7203,30.2908],bursa:[40.195,29.06],canakkale:[40.1553,26.4142],cankiri:[40.6013,33.6134],corum:[40.5506,34.9556],denizli:[37.7765,29.0864],diyarbakir:[37.9144,40.2306],edirne:[41.6818,26.5623],elazig:[38.681,39.2264],erzincan:[39.75,39.5],erzurum:[39.9043,41.2679],eskisehir:[39.7767,30.5206],gaziantep:[37.0662,37.3833],giresun:[40.9128,38.3895],gumushane:[40.4603,39.4814],hakkari:[37.5744,43.7408],hatay:[36.2023,36.1606],isparta:[37.7648,30.5566],mersin:[36.8121,34.6415],istanbul:[41.0082,28.9784],izmir:[38.4237,27.1428],kars:[40.6013,43.0975],kastamonu:[41.3887,33.7827],kayseri:[38.7312,35.4787],kirklareli:[41.7351,27.2252],kirsehir:[39.1425,34.1709],kocaeli:[40.8533,29.8815],konya:[37.8746,32.4932],kutahya:[39.4192,29.9857],malatya:[38.3552,38.3095],manisa:[38.6191,27.4289],kahramanmaras:[37.5753,36.9228],mardin:[37.3212,40.7245],mugla:[37.2153,28.3636],mus:[38.7433,41.5065],nevsehir:[38.6244,34.7142],nigde:[37.9698,34.6766],ordu:[40.9839,37.8764],rize:[41.0201,40.5234],sakarya:[40.7569,30.3781],samsun:[41.2867,36.33],siirt:[37.9333,41.95],sinop:[42.0264,35.1551],sivas:[39.7477,37.0179],tekirdag:[40.978,27.511],tokat:[40.3167,36.55],trabzon:[41.0015,39.7178],tunceli:[39.1079,39.5401],sanliurfa:[37.1674,38.7955],usak:[38.6823,29.4082],van:[38.4891,43.4089],yozgat:[39.8181,34.8147],zonguldak:[41.4564,31.7987],aksaray:[38.3687,34.037],bayburt:[40.2552,40.2249],karaman:[37.181,33.215],kirikkale:[39.8468,33.5153],batman:[37.8812,41.1351],sirnak:[37.5164,42.4611],bartin:[41.6344,32.3375],ardahan:[41.1105,42.7022],igdir:[39.9201,44.0436],yalova:[40.65,29.2667],karabuk:[41.2061,32.6204],kilis:[36.7184,37.1212],osmaniye:[37.0742,36.2478],duzce:[40.8438,31.1565]};

const DEFAULT_CONFIG={"site": {"announcement": "", "maintenance": false, "defaultCity": "istanbul", "siteName": "AltınNeKadar", "domainLabel": "altinnekadar.com.tr", "logoPath": "", "faviconPath": "/favicon.svg", "heroImagePath": "", "primaryColor": "#e1a900", "accentColor": "#f4c430"}, "home": {"eyebrow": "ALTIN • DÖVİZ • HESAPLAMA", "heroTitleBefore": "Bugün", "heroHighlight": "altın", "heroTitleAfter": "ne kadar?", "heroDescription": "Şehrine göre yerel altın fiyatlarını, TCMB döviz kurlarını ve finansal hesaplama araçlarını tek ekranda takip et.", "goldSectionTitle": "altın fiyatları", "fxSectionTitle": "Güncel döviz kurları", "toolsSectionTitle": "Hesaplama araçları", "citiesSectionTitle": "Şehrine göre altın fiyatları", "showMarket": true, "showGold": true, "showFx": true, "showCalculators": true, "showCities": true, "showBenefits": true}, "navigation": {"gold": "Altın Fiyatları", "fx": "Döviz Kurları", "tools": "Hesaplamalar", "cities": "Şehirler"}, "footer": {"description": "Altın, döviz ve günlük finans hesaplamaları.", "contactEmail": "", "copyright": "AltınNeKadar.com.tr", "showLegalLinks": true}, "seo": {"defaultTitle": "Bugün Altın Ne Kadar? Güncel Altın ve Döviz Fiyatları", "defaultDescription": "Güncel altın ve TCMB döviz kurlarını takip et; kredi, KDV, yüzde ve zam hesaplama araçlarını kullan.", "googleSiteVerification": ""}, "fx": {"enabled": true, "refreshMinutes": 5}, "tools": {"gold": true, "loan": true, "percent": true, "vat": true, "raise": true}, "ads": {"enabled": true, "adsenseClient": "ca-pub-3281657102517909", "topSlot": "", "middleSlot": ""}, "pages": {"aboutTitle": "Hakkımızda", "aboutBody": "AltınNeKadar.com.tr; altın, döviz ve finansal hesaplama araçlarını sade bir arayüzde sunar.", "privacyTitle": "Gizlilik", "privacyBody": "Gizlilik metni yönetim panelinden güncellenebilir.", "termsTitle": "Kullanım Şartları", "termsBody": "Fiyat ve hesaplamalar bilgilendirme amaçlıdır."}, "seoAutomation":{"enabled":true,"mode":"auto"}, "cities": {}};
function clone(v){return JSON.parse(JSON.stringify(v))}
function mergeConfig(base,extra){
  const out=clone(base); if(!extra||typeof extra!=="object")return out;
  for(const k of ["site","home","navigation","footer","seo","fx","tools","ads","pages","seoAutomation"]) if(extra[k]&&typeof extra[k]==="object") out[k]={...out[k],...extra[k]};
  if(extra.cities&&typeof extra.cities==="object")out.cities=extra.cities;
  return out;
}
function loadConfig(){try{return mergeConfig(DEFAULT_CONFIG,JSON.parse(fs.readFileSync(CONFIG_FILE,"utf8")))}catch{return clone(DEFAULT_CONFIG)}}
let siteConfig=loadConfig();
function seoAutomationEnabled(){return SEO_AUTO_DEFAULT&&siteConfig?.seoAutomation?.enabled!==false&&siteConfig?.seoAutomation?.mode!=="manual"}

function text(v,max=1000){return String(v??"").slice(0,max)}
function bool(v){return Boolean(v)}
function color(v,fallback){return /^#[0-9a-fA-F]{6}$/.test(String(v||""))?String(v):fallback}
function safeConfig(input){
  const c=mergeConfig(DEFAULT_CONFIG,input);
  c.site={...c.site,announcement:text(c.site.announcement,500),maintenance:bool(c.site.maintenance),defaultCity:CITIES[c.site.defaultCity]?c.site.defaultCity:"istanbul",siteName:text(c.site.siteName,80),domainLabel:text(c.site.domainLabel,120),logoPath:text(c.site.logoPath,300),faviconPath:text(c.site.faviconPath,300),heroImagePath:text(c.site.heroImagePath,300),primaryColor:color(c.site.primaryColor,"#e1a900"),accentColor:color(c.site.accentColor,"#f4c430")};
  for(const k of ["eyebrow","heroTitleBefore","heroHighlight","heroTitleAfter","heroDescription","goldSectionTitle","fxSectionTitle","toolsSectionTitle","citiesSectionTitle"])c.home[k]=text(c.home[k],k==="heroDescription"?500:120);
  for(const k of ["showMarket","showGold","showFx","showCalculators","showCities","showBenefits"])c.home[k]=bool(c.home[k]);
  for(const k of ["gold","fx","tools","cities"])c.navigation[k]=text(c.navigation[k],60);
  c.footer.description=text(c.footer.description,500);c.footer.contactEmail=text(c.footer.contactEmail,160);c.footer.copyright=text(c.footer.copyright,120);c.footer.showLegalLinks=bool(c.footer.showLegalLinks);
  c.seo.defaultTitle=text(c.seo.defaultTitle,180);c.seo.defaultDescription=text(c.seo.defaultDescription,320);c.seo.googleSiteVerification=text(c.seo.googleSiteVerification,180);
  c.seoAutomation={enabled:bool(c.seoAutomation?.enabled),mode:["manual","auto"].includes(c.seoAutomation?.mode)?c.seoAutomation.mode:"auto"};
  c.fx.enabled=bool(c.fx.enabled);c.fx.refreshMinutes=Math.max(1,Math.min(60,Number(c.fx.refreshMinutes)||5));
  for(const k of Object.keys(c.tools))c.tools[k]=bool(c.tools[k]);
  c.ads.enabled=bool(c.ads.enabled);for(const k of ["adsenseClient","topSlot","middleSlot"])c.ads[k]=text(c.ads[k],120);
  for(const k of Object.keys(c.pages))c.pages[k]=text(c.pages[k],k.endsWith("Body")?12000:160);
  const cleanCities={};
  for(const [city,v] of Object.entries(c.cities||{})){
    if(!CITIES[city]||!v||typeof v!=="object")continue;
    const mode=["none","manual","adapter"].includes(v.sourceMode)?v.sourceMode:"none",prices={};
    for(const key of ["gram","ceyrek","yarim","tam","cumhuriyet","bilezik22"]){
      const p=v.prices?.[key]||{};prices[key]={buy:Math.max(0,Number(p.buy)||0),sell:Math.max(0,Number(p.sell)||0)};
    }
    cleanCities[city]={sourceMode:mode,sourceName:text(v.sourceName,180),sourceUrl:text(v.sourceUrl,600),prices,updatedAt:v.updatedAt||new Date().toISOString()};
  }
  c.cities=cleanCities;
  return c;
}
function saveLocal(c){fs.mkdirSync(DATA_DIR,{recursive:true});fs.writeFileSync(CONFIG_FILE,JSON.stringify(c,null,2));siteConfig=c}

function ghEnv(){return {token:process.env.GITHUB_TOKEN,owner:process.env.GITHUB_OWNER,repo:process.env.GITHUB_REPO,branch:process.env.GITHUB_BRANCH||"main"}}
async function githubPut(repoPath,buffer,message){
  const {token,owner,repo,branch}=ghEnv();if(!token||!owner||!repo)return false;
  const api=`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${repoPath.split("/").map(encodeURIComponent).join("/")}`;
  const headers={Authorization:`Bearer ${token}`,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"BugunAltin.com/1.0"};
  let sha;const cur=await fetch(`${api}?ref=${encodeURIComponent(branch)}`,{headers});
  if(cur.ok)sha=(await cur.json()).sha;else if(cur.status!==404)throw new Error("github_read_failed");
  const body={message,content:buffer.toString("base64"),branch,...(sha?{sha}:{})};
  const r=await fetch(api,{method:"PUT",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok)throw new Error("github_write_failed");return true;
}
async function persistConfig(c){return githubPut("data/site-config.json",Buffer.from(JSON.stringify(c,null,2)),"Panel ayarlarını güncelle")}

function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]))}
function plainTextHtml(s){return esc(s).replace(/\n/g,"<br>")}
const GOLD_SEO_PRODUCTS={
  "gram-altin":{key:"gram",name:"Gram Altın",short:"gram altın",question:"Gram altın bugün ne kadar?"},
  "ceyrek-altin":{key:"ceyrek",name:"Çeyrek Altın",short:"çeyrek altın",question:"Çeyrek altın bugün ne kadar?"},
  "yarim-altin":{key:"yarim",name:"Yarım Altın",short:"yarım altın",question:"Yarım altın bugün ne kadar?"},
  "tam-altin":{key:"tam",name:"Tam Altın",short:"tam altın",question:"Tam altın bugün ne kadar?"},
  "cumhuriyet-altini":{key:"cumhuriyet",name:"Cumhuriyet Altını",short:"Cumhuriyet altını",question:"Cumhuriyet altını bugün ne kadar?"},
  "22-ayar-bilezik":{key:"bilezik22",name:"22 Ayar Bilezik",short:"22 ayar bilezik",question:"22 ayar bilezik bugün ne kadar?"}
};
function faqHtml(items){
  return `<div class="seo-faq"><h2>Sık sorulan sorular</h2>${items.map(([q,a])=>`<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>`;
}
function seoLinksHtml(activeCity){
  const featured=["istanbul","ankara","izmir","sakarya","bursa","antalya","kocaeli","konya","adana","gaziantep"];
  const cities=featured.filter(x=>x!==activeCity).map(x=>`<a href="/${x}-altin-fiyatlari">${esc(CITIES[x])} altın fiyatları</a>`).join("");
  const products=Object.entries(GOLD_SEO_PRODUCTS).map(([slug,p])=>`<a href="/${slug}">${esc(p.name)}</a>`).join("");
  return `<div class="seo-links"><div><h3>Popüler şehirler</h3>${cities}</div><div><h3>Altın türleri</h3>${products}</div></div>`;
}
function citySeoContent(citySlug){
  const city=CITIES[citySlug];
  const source=citySourceRegistry?.[citySlug];
  const sourceText=source?.official?`${city} için mümkün olduğunda doğrulanmış resmî/yerel kaynak kullanılır.`:
    source?.local?`${city} için tanımlı şehir özel canlı kaynak önceliklidir.`:
    `${city} için doğrulanmış şehir özel kaynak yoksa Harem Altın canlı verisi yedek kaynak olarak kullanılır.`;
  const faqs=[
    [`${city} gram altın fiyatı ne kadar?`,`${city} gram altın alış ve satış fiyatları sayfanın üst bölümünde canlı olarak gösterilir ve kaynak güncellendikçe yenilenir.`],
    [`${city} çeyrek altın ne kadar?`,`${city} çeyrek altın alış ve satış değerlerini canlı fiyat kartlarından takip edebilirsiniz.`],
    [`${city} altın fiyatları neden kuyumcudan kuyumcuya değişir?`,`İşçilik, stok, ödeme yöntemi, mağaza politikası ve alış-satış makası nedeniyle kuyumcu fiyatları arasında fark oluşabilir.`],
    [`${city} altın fiyatları ne zaman güncellenir?`,`Bugün Altın canlı kaynakları periyodik olarak kontrol eder. Sayfada görünen güncelleme zamanı verinin son alınma zamanını gösterir.`]
  ];
  return `<div class="seo-copy">
    <span class="kicker">${esc(city.toLocaleUpperCase("tr-TR"))} ALTIN REHBERİ</span>
    <h2>${esc(city)} altın fiyatları nasıl takip edilir?</h2>
    <p>${esc(city)} altın fiyatları sayfasında gram altın, çeyrek altın, yarım altın, tam altın, Cumhuriyet altını ve 22 ayar bilezik alış-satış değerlerini tek ekranda takip edebilirsiniz. Fiyat kartları canlı veri kaynağına göre yenilenir.</p>
    <p>${esc(sourceText)} Gösterilen değerler bilgilendirme amaçlıdır; fiziki kuyumcu satış fiyatı işçilik ve mağaza koşullarına göre farklı olabilir.</p>
    <h2>${esc(city)}'da bugün gram ve çeyrek altın</h2>
    <p>Gün içinde altın fiyatları döviz kuru, ons altın ve piyasa hareketlerine bağlı olarak değişebilir. Bu nedenle alış veya satış kararı öncesinde kartların üzerindeki güncel alış-satış değerlerini ve veri zamanını kontrol etmek faydalıdır.</p>
    ${faqHtml(faqs)}
    ${seoLinksHtml(citySlug)}
  </div>`;
}
function productSeoContent(slug){
  const p=GOLD_SEO_PRODUCTS[slug];
  const faqs=[
    [p.question,`${p.name} güncel alış ve satış fiyatı sayfanın canlı fiyat bölümünde görüntülenir.`],
    [`${p.name} alış ve satış fiyatı neden farklı?`,`Kuyumcu ve piyasa işlemlerinde alış-satış makası bulunduğu için iki fiyat aynı değildir.`],
    [`${p.name} fiyatı neye göre değişir?`,`Ons altın, döviz kuru, piyasa likiditesi ve ürünün fiziki işlem koşulları fiyat üzerinde etkili olabilir.`],
    [`${p.name} fiyatları şehirden şehre değişir mi?`,`Yerel kuyumcu piyasası, işçilik ve mağaza koşulları nedeniyle şehirler arasında farklılık görülebilir.`]
  ];
  return `<div class="seo-copy">
    <span class="kicker">ALTIN FİYATLARI</span>
    <h2>${esc(p.name)} bugün ne kadar?</h2>
    <p>${esc(p.name)} alış ve satış fiyatlarını Bugün Altın üzerinden canlı takip edebilirsiniz. Ana fiyat kartlarında güncel değerler gösterilir; şehir seçerek yerel veya tanımlı yedek kaynağa göre fiyat görünümünü değiştirebilirsiniz.</p>
    <h2>${esc(p.name)} hesaplama</h2>
    <p>Sayfadaki altın hesaplama aracına miktar girerek seçtiğiniz ${esc(p.short)} için yaklaşık TL karşılığını hesaplayabilirsiniz. Fiziki alım-satımda kuyumcu işçiliği ve alış-satış farkı nedeniyle gerçek işlem tutarı değişebilir.</p>
    ${faqHtml(faqs)}
    ${seoLinksHtml("istanbul")}
  </div>`;
}
function schemaBundle(page){
  const graph=[
    {"@type":"WebSite","@id":`${BASE}/#website`,name:siteConfig.site.siteName||"Bugün Altın",url:BASE,inLanguage:"tr-TR"},
    {"@type":"Organization","@id":`${BASE}/#organization`,name:siteConfig.site.siteName||"Bugün Altın",url:BASE}
  ];
  if(page.breadcrumbs){
    graph.push({"@type":"BreadcrumbList","@id":`${page.canonical}#breadcrumb`,itemListElement:page.breadcrumbs.map((b,i)=>({"@type":"ListItem",position:i+1,name:b.name,item:b.url}))});
  }
  if(page.faqs){
    graph.push({"@type":"FAQPage","@id":`${page.canonical}#faq`,mainEntity:page.faqs.map(([q,a])=>({"@type":"Question",name:q,acceptedAnswer:{"@type":"Answer",text:a}}))});
  }
  graph.push({"@type":"WebPage","@id":`${page.canonical}#webpage`,url:page.canonical,name:page.title,description:page.desc,isPartOf:{"@id":`${BASE}/#website`},inLanguage:"tr-TR"});
  return JSON.stringify({"@context":"https://schema.org","@graph":graph});
}
function renderTemplate({title,desc,canonical,schema,seoContent}){
  const verification=siteConfig.seo.googleSiteVerification?`<meta name="google-site-verification" content="${esc(siteConfig.seo.googleSiteVerification)}">`:"";
  const adsenseClient=/^ca-pub-\d+$/.test(String(siteConfig.ads?.adsenseClient||""))?String(siteConfig.ads.adsenseClient):"";
  const adsense=siteConfig.ads?.enabled&&adsenseClient?`<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(adsenseClient)}" crossorigin="anonymous"></script>`:"";
  return fs.readFileSync(path.join(PUBLIC,"index.html"),"utf8")
   .replaceAll("__TITLE__",esc(title)).replaceAll("__DESCRIPTION__",esc(desc)).replaceAll("__CANONICAL__",canonical)
   .replace("__SCHEMA__",schema).replace("__GOOGLE_VERIFY__",verification).replace("__ADSENSE__",adsense).replace("__FAVICON__",esc(siteConfig.site.faviconPath||"/favicon.svg"))
   .replace("__SEO_CONTENT__",seoContent||"");
}
function renderHome(citySlug="istanbul",isRoot=false){
  const city=CITIES[citySlug]||"Türkiye";
  const title=isRoot?(siteConfig.seo.defaultTitle||"Bugün Altın - Güncel Altın ve Döviz Fiyatları"):`${city} Altın Fiyatları Bugün - Gram, Çeyrek, Bilezik | Bugün Altın`;
  const desc=isRoot?(siteConfig.seo.defaultDescription||"Bugün Altın ile gram, çeyrek, yarım ve tam altın fiyatlarını takip edin."):`${city} altın fiyatları bugün ne kadar? Gram altın, çeyrek altın, yarım, tam, Cumhuriyet altını ve 22 ayar bilezik güncel alış-satış fiyatlarını takip edin.`;
  const canonical=isRoot?`${BASE}/`:`${BASE}/${citySlug}-altin-fiyatlari`;
  const faqs=[
    [`${city} gram altın fiyatı ne kadar?`,`${city} gram altın alış ve satış fiyatları sayfanın canlı fiyat bölümünde gösterilir.`],
    [`${city} çeyrek altın ne kadar?`,`${city} çeyrek altın alış ve satış değerlerini canlı kartlardan takip edebilirsiniz.`],
    [`${city} altın fiyatları neden değişir?`,`Altın fiyatları ons altın, döviz kuru ve piyasa hareketlerinden etkilenebilir.`],
    [`${city} fiyatları kuyumcuda farklı olabilir mi?`,`Evet. İşçilik, alış-satış makası ve mağaza koşulları nedeniyle farklılık oluşabilir.`]
  ];
  const breadcrumbs=isRoot?[{name:"Ana Sayfa",url:`${BASE}/`}]:[{name:"Ana Sayfa",url:`${BASE}/`},{name:`${city} Altın Fiyatları`,url:canonical}];
  return renderTemplate({title,desc,canonical,schema:schemaBundle({title,desc,canonical,faqs,breadcrumbs}),seoContent:`${isRoot?renderHomeNewsSection():""}${citySeoContent(citySlug)}`});
}
function renderProductPage(slug){
  const p=GOLD_SEO_PRODUCTS[slug]; 
  if(!p)return null;
  const title=`${p.name} Ne Kadar? Güncel Alış Satış Fiyatı | Bugün Altın`; 

  const desc=`${p.name} ne kadar? Güncel ${p.short} alış ve satış fiyatını, şehir bazlı altın fiyatlarını ve hızlı altın hesaplama aracını Bugün Altın'da takip edin.`;

  const canonical=`${BASE}/${slug}`;

  const faqs=[
    [`${p.name} ne kadar?`,`${p.name} güncel alış ve satış fiyatı canlı fiyat bölümünde gösterilir.`],
    [`${p.name} fiyatı neden değişir?`,`Ons altın, döviz kuru ve piyasa hareketleri fiyat üzerinde etkili olabilir.`],
    [`${p.name} alış satış farkı nedir?`,`Alış ve satış arasında piyasa ve kuyumcu makası bulunabilir.`],
    [`${p.name} şehirden şehre değişir mi?`,`Yerel kuyumcu koşulları nedeniyle şehirler arasında farklılık görülebilir.`]
  ];

  const breadcrumbs=[
    {name:"Ana Sayfa",url:`${BASE}/`},
    {name:p.name,url:canonical}
  ];

  return renderTemplate({
    title,
    desc,
    canonical,
    schema:schemaBundle({
      title,
      desc,
      canonical,
      faqs,
      breadcrumbs
    }),
    seoContent:productSeoContent(slug)
  });
}

function renderCityProductPage(citySlug,productSlug){
  const cityName=CITIES[citySlug];
  const p=GOLD_SEO_PRODUCTS[productSlug];

  if(!cityName||!p)return null;

  const title=`${cityName} ${p.name} Ne Kadar? Güncel Alış Satış Fiyatı | Bugün Altın`;

  const desc=`${cityName} ${p.name} ne kadar? Güncel ${p.short} alış ve satış fiyatlarını, şehir bazlı altın fiyatlarını ve hızlı altın hesaplama aracını Bugün Altın'da takip edin.`;

  const canonical=`${BASE}/${citySlug}-${productSlug}`;

  const faqs=[
    [
      `${cityName} ${p.name} ne kadar?`,
      `${cityName} ${p.name} güncel alış ve satış fiyatlarını Bugün Altın üzerinden takip edebilirsiniz.`
    ],
    [
      `${cityName} ${p.name} fiyatı neden değişir?`,
      `Ons altın, döviz kuru, serbest piyasa hareketleri ve yerel kuyumcu koşulları fiyatları etkileyebilir.`
    ],
    [
      `${cityName} ${p.name} alış satış farkı nedir?`,
      `Kuyumcuların alış ve satış fiyatları arasında piyasa koşullarına göre makas bulunabilir.`
    ],
    [
      `${cityName} altın fiyatları diğer şehirlerden farklı olabilir mi?`,
      `Yerel piyasa koşulları ve kuyumcu fiyatlamaları nedeniyle şehirler arasında küçük farklılıklar görülebilir.`
    ]
  ];

  const breadcrumbs=[
    {name:"Ana Sayfa",url:`${BASE}/`},
    {
      name:`${cityName} Altın Fiyatları`,
      url:`${BASE}/${citySlug}-altin-fiyatlari`
    },
    {
      name:`${cityName} ${p.name}`,
      url:canonical
    }
  ];

  return renderTemplate({
    title,
    desc,
    canonical,
    schema:schemaBundle({
      title,
      desc,
      canonical,
      faqs,
      breadcrumbs
    }),
    seoContent:`
      <section class="seo-content">
        <h1>${cityName} ${p.name} Ne Kadar?</h1>

        <p>
          ${cityName} ${p.name} ne kadar sorusunun güncel yanıtını
          Bugün Altın üzerinden takip edebilirsiniz. Alış ve satış fiyatları
          piyasa hareketlerine göre gün içerisinde değişebilir.
        </p>

        <h2>${cityName} ${p.name} Güncel Alış Satış Fiyatı</h2>

        <p>
          ${cityName} için güncel ${p.name.toLowerCase()} fiyatlarını,
          diğer altın türlerini ve şehir bazlı piyasa verilerini aynı sayfa
          üzerinden karşılaştırabilirsiniz.
        </p>
      </section>
    `
  });
}
function simplePage(title,body){
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font-family:system-ui;max-width:850px;margin:60px auto;padding:20px;line-height:1.7}a{color:#9a7300}</style></head><body><a href="/">← Ana sayfa</a><h1>${esc(title)}</h1>${body}</body></html>`;
}

app.use((req,res,next)=>{res.set({"X-Content-Type-Options":"nosniff","X-Frame-Options":"SAMEORIGIN","Referrer-Policy":"strict-origin-when-cross-origin","Permissions-Policy":"geolocation=(self)","Cross-Origin-Opener-Policy":"same-origin","Content-Security-Policy":"default-src 'self'; img-src 'self' data: blob: https://*.google.com https://*.googleusercontent.com https://*.googlesyndication.com https://*.doubleclick.net; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://s3.tradingview.com https://www.googletagmanager.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net; connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://*.googlesyndication.com https://*.doubleclick.net; frame-src https://www.tradingview.com https://s.tradingview.com https://*.tradingview-widget.com https://*.googlesyndication.com https://*.doubleclick.net https://*.google.com; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'; upgrade-insecure-requests"});next()});
app.get("/sitemap-dynamic.xml",(req,res)=>{
  const escXml=value=>String(value??"")
    .replace(/&/g,"&amp;")
    .replace(/</g,"&lt;")
    .replace(/>/g,"&gt;")
    .replace(/"/g,"&quot;")
    .replace(/'/g,"&apos;");

  const urls=[];

  const addUrl=(loc,lastmod=null,priority="0.7")=>{
    let xml=`<url><loc>${escXml(loc)}</loc>`;
    if(lastmod) xml+=`<lastmod>${escXml(lastmod)}</lastmod>`;
    xml+=`<changefreq>daily</changefreq><priority>${priority}</priority></url>`;
    urls.push(xml);
  };

  const posts=publishedNews(loadSeoPosts());
  addUrl(`${BASE}/haberler`,null,"0.8");

  for(const p of posts){
    addUrl(
      `${BASE}/haberler/${p.slug}`,
      p.updatedAt||p.publishedAt,
      "0.7"
    );
  }

  for(const citySlug of Object.keys(CITIES)){
    addUrl(`${BASE}/${citySlug}-altin-fiyatlari`,null,"0.8");
  }

  for(const productSlug of Object.keys(GOLD_SEO_PRODUCTS)){
    addUrl(`${BASE}/${productSlug}`,null,"0.8");
  }

  for(const citySlug of Object.keys(CITIES)){
    for(const productSlug of Object.keys(GOLD_SEO_PRODUCTS)){
      addUrl(`${BASE}/${citySlug}-${productSlug}`,null,"0.7");
    }
  }

  const xml=
    `<?xml version="1.0" encoding="UTF-8"?>\n`+
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`+
    urls.join("\n")+
    `\n</urlset>`;

  res.set("Content-Type","application/xml; charset=utf-8");
  res.send(xml);
});

app.use(express.static(PUBLIC,{maxAge:"1d",etag:true,index:false,immutable:false}));
app.use(express.json({limit:"3mb"}));

function cookies(req){return Object.fromEntries(String(req.headers.cookie||"").split(";").map(x=>x.trim().split("=")).filter(x=>x.length===2).map(([k,v])=>[k,decodeURIComponent(v)]))}
function adminConfigured(){return Boolean(process.env.ADMIN_PASSWORD&&process.env.ADMIN_SECRET)}
function signSession(payload){const body=Buffer.from(JSON.stringify(payload)).toString("base64url");const sig=crypto.createHmac("sha256",process.env.ADMIN_SECRET||"disabled").update(body).digest("base64url");return `${body}.${sig}`}
function validSession(req){if(!adminConfigured())return false;const token=cookies(req).ank_admin;if(!token)return false;const [body,sig]=token.split(".");if(!body||!sig)return false;const expected=crypto.createHmac("sha256",process.env.ADMIN_SECRET).update(body).digest("base64url");try{if(!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return false;const p=JSON.parse(Buffer.from(body,"base64url").toString());return Number(p.exp)>Date.now()}catch{return false}}
function requireAdmin(req,res,next){if(!validSession(req))return res.status(401).json({error:"unauthorized"});next()}
const loginAttempts=new Map();
app.get("/admin",(req,res)=>res.sendFile(path.join(PUBLIC,"admin.html")));
app.get("/api/admin/session",(req,res)=>res.json({configured:adminConfigured(),authenticated:validSession(req)}));
app.post("/api/admin/login",(req,res)=>{if(!adminConfigured())return res.status(503).json({error:"admin_not_configured"});const key=req.ip||"unknown",now=Date.now(),a=loginAttempts.get(key)||{count:0,until:0};if(a.until>now)return res.status(429).json({error:"too_many_attempts"});const e=crypto.createHash("sha256").update(String(process.env.ADMIN_PASSWORD)).digest(),g=crypto.createHash("sha256").update(String(req.body?.password||"")).digest();if(!crypto.timingSafeEqual(e,g)){a.count++;if(a.count>=5){a.count=0;a.until=now+15*60_000}loginAttempts.set(key,a);return res.status(401).json({error:"invalid_credentials"})}loginAttempts.delete(key);const t=signSession({exp:Date.now()+8*60*60_000});res.setHeader("Set-Cookie",`ank_admin=${encodeURIComponent(t)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`);res.json({ok:true})});
app.post("/api/admin/logout",(req,res)=>{res.setHeader("Set-Cookie","ank_admin=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0");res.json({ok:true})});

const verifiedSources={}; // Doğrulanmış şehir adaptörleri buraya eklenir.
app.get("/api/admin/config",requireAdmin,(req,res)=>res.json({config:siteConfig,cities:CITIES}));
app.get("/api/admin/status",requireAdmin,async(req,res)=>{const configuredSources=Object.values(siteConfig.cities||{}).filter(x=>x.sourceMode==="manual"||x.sourceMode==="adapter").length;const central=await fetchCentralGold();res.json({service:"altinnekadar.com.tr",node:process.version,uptime:process.uptime(),adapters:Object.keys(verifiedSources).length,configuredSources,centralGoldConfigured:Boolean(process.env.GOLD_API_KEY),centralGoldLive:Boolean(central?.prices?.length),centralGoldUpdatedAt:central?.fetchedAt||null,centralGoldCacheMinutes:CENTRAL_GOLD_TTL/60000,centralGoldLastError:centralGoldCache.lastError,githubPersistence:Boolean(ghEnv().token&&ghEnv().owner&&ghEnv().repo)})});
app.put("/api/admin/config",requireAdmin,async(req,res)=>{try{const c=safeConfig(req.body?.config);saveLocal(c);let githubCommitted=false;try{githubCommitted=await persistConfig(c)}catch(e){console.error("GitHub config:",e.message)}goldCache.clear();res.json({ok:true,githubCommitted})}catch{res.status(400).json({error:"invalid_config"})}});

const ALLOWED_MIME={"image/png":"png","image/jpeg":"jpg","image/webp":"webp","image/x-icon":"ico"};
app.post("/api/admin/media",requireAdmin,async(req,res)=>{try{
 const kind=String(req.body?.kind||"");if(!["logo","favicon","hero"].includes(kind))return res.status(400).json({error:"invalid_kind"});
 const mime=String(req.body?.mime||"");const ext=ALLOWED_MIME[mime];if(!ext)return res.status(400).json({error:"invalid_type"});
 const buffer=Buffer.from(String(req.body?.dataBase64||""),"base64");if(!buffer.length||buffer.length>2*1024*1024)return res.status(400).json({error:"invalid_size"});
 fs.mkdirSync(UPLOADS,{recursive:true});const filename=`${kind}.${ext}`,local=path.join(UPLOADS,filename);fs.writeFileSync(local,buffer);
 const publicPath=`/uploads/${filename}`;if(kind==="logo")siteConfig.site.logoPath=publicPath;if(kind==="favicon")siteConfig.site.faviconPath=publicPath;if(kind==="hero")siteConfig.site.heroImagePath=publicPath;saveLocal(siteConfig);
 let mediaCommitted=false,configCommitted=false;try{mediaCommitted=await githubPut(`public/uploads/${filename}`,buffer,`${kind} görselini güncelle`);configCommitted=await persistConfig(siteConfig)}catch(e){console.error("GitHub media:",e.message)}
 res.json({ok:true,path:publicPath,githubCommitted:mediaCommitted&&configCommitted});
}catch{res.status(400).json({error:"media_upload_failed"})}});

app.get("/api/site-config",(req,res)=>{res.set("Cache-Control","public,max-age=30").json({site:siteConfig.site,home:siteConfig.home,navigation:siteConfig.navigation,footer:siteConfig.footer,fx:siteConfig.fx,tools:siteConfig.tools,ads:siteConfig.ads})});


const CENTRAL_GOLD_BASE="https://api.apinoktam.erenozdemir.com.tr/v1/altin";
const CENTRAL_GOLD_TTL=Math.max(5,Number(process.env.GOLD_CACHE_MINUTES)||60)*60_000;
let centralGoldCache={time:0,data:null,lastError:null};
function parseGoldNumber(v){if(typeof v==="number")return Number.isFinite(v)?v:null;let s=String(v??"").trim();if(!s)return null;if(s.includes(",")&&s.includes("."))s=s.replace(/\./g,"").replace(",", ".");else if(s.includes(","))s=s.replace(",", ".");const n=Number(s);return Number.isFinite(n)?n:null}
function centralGoldKey(item){const symbol=String(item?.sembol||"").toUpperCase(),tur=String(item?.tur||"").toLocaleLowerCase("tr-TR"),isim=String(item?.isim||"").toLocaleLowerCase("tr-TR");if(symbol==="GRA"||tur==="gram"||isim.includes("gram alt"))return "gram";if(tur==="ceyrek"||tur==="çeyrek"||isim.includes("çeyrek"))return "ceyrek";if(tur==="yarim"||tur==="yarım"||isim.includes("yarım"))return "yarim";if(tur==="tam"||isim.includes("tam alt"))return "tam";if(tur==="cumhuriyet"||isim.includes("cumhuriyet"))return "cumhuriyet";if(tur.includes("22")||isim.includes("22 ayar"))return "bilezik22";return null}
function centralGoldName(key){return {gram:"Gram Altın",ceyrek:"Çeyrek Altın",yarim:"Yarım Altın",tam:"Tam Altın",cumhuriyet:"Cumhuriyet Altını",bilezik22:"22 Ayar Bilezik"}[key]||key}
function centralGoldList(json){
  if(Array.isArray(json?.data?.kalemler))return json.data.kalemler;
  if(Array.isArray(json?.kalemler))return json.kalemler;
  if(Array.isArray(json?.data))return json.data;
  if(Array.isArray(json?.prices))return json.prices;
  if(Array.isArray(json?.result))return json.result;
  if(Array.isArray(json?.data?.prices))return json.data.prices;
  if(Array.isArray(json?.data?.items))return json.data.items;
  return [];
}
function centralGoldValue(item,side){
  const fields=side==="buy"?["alis","alış","buy","buying","bid"]:["satis","satış","sell","selling","ask"];
  for(const field of fields){
    if(item?.[field]!==undefined&&item?.[field]!==null){
      const n=parseGoldNumber(item[field]);
      if(n!==null)return n;
    }
  }
  return null;
}
async function fetchCentralGold(force=false){
  const now=Date.now();
  if(!force&&centralGoldCache.data&&now-centralGoldCache.time<CENTRAL_GOLD_TTL)return centralGoldCache.data;
  const apiKey=String(process.env.GOLD_API_KEY||"").trim();
  if(apiKey&&[...apiKey].some(ch=>ch.charCodeAt(0)>255)){centralGoldCache.lastError="GOLD_API_KEY_non_ascii";return centralGoldCache.data||null;}
  if(!apiKey){centralGoldCache.lastError="GOLD_API_KEY_missing";return centralGoldCache.data||null;}
  try{
    const r=await fetch(CENTRAL_GOLD_BASE,{headers:{
      "Authorization":`Bearer ${apiKey}`,
      "x-api-key":apiKey,
      "Accept":"application/json",
      "User-Agent":"BugunAltin.com/1.0"
    },signal:AbortSignal.timeout(10000)});
    const raw=await r.text();
    let json=null;
    try{json=raw?JSON.parse(raw):null}catch{throw new Error(`gold_api_non_json_${r.status}`)}
    if(!r.ok){
      const msg=String(json?.error?.message||json?.message||json?.error||"").replace(/\s+/g,"_").slice(0,80);
      throw new Error(`gold_api_http_${r.status}${msg?`_${msg}`:""}`);
    }
    const items=centralGoldList(json);
    if(!items.length){
      const msg=String(json?.error?.message||json?.message||json?.error||"").replace(/\s+/g,"_").slice(0,80);
      throw new Error(msg?`gold_api_${msg}`:"gold_api_empty_response");
    }
    const prices=[],seen=new Set();
    for(const item of items){
      const key=centralGoldKey(item);
      if(!key||seen.has(key))continue;
      const buy=centralGoldValue(item,"buy"),sell=centralGoldValue(item,"sell");
      const change=parseGoldNumber(item?.degisim??item?.değişim??item?.change);
      if(buy==null&&sell==null)continue;
      prices.push({key,name:centralGoldName(key),buy:buy??sell??0,sell:sell??buy??0,change:change??0});
      seen.add(key);
    }
    if(!prices.some(p=>p.key==="gram"))throw new Error("gold_api_missing_gram");
    const data={verified:true,central:true,sourceName:"apinoktam Altın API",sourceUrl:"https://apinoktam.erenozdemir.com.tr/docs",providerSource:json?.meta?.kaynak||json?.source||"truncgil.com",updatedAt:json?.data?.tarih||json?.meta?.updatedAt||json?.updatedAt||new Date().toISOString(),fetchedAt:new Date().toISOString(),prices};
    centralGoldCache={time:now,data,lastError:null};
    return data;
  }catch(err){
    centralGoldCache.lastError=String(err?.message||err);
    console.error("Central gold:",centralGoldCache.lastError);
    return centralGoldCache.data||null;
  }
}


const HAREM_GOLD_URLS=["https://api.hasfiyat.com/api/prices?source=harem","https://api.hasfiyat.com/api/prices?source=harem-canli"];
const HAREM_TTL=Math.max(15,Number(process.env.HAREM_CACHE_SECONDS)||60)*1000;
let haremCache={time:0,data:null,lastError:null};

function haremNormalize(value){
  return String(value??"")
    .toLocaleUpperCase("tr-TR")
    .replaceAll("İ","I").replaceAll("Ş","S").replaceAll("Ğ","G")
    .replaceAll("Ü","U").replaceAll("Ö","O").replaceAll("Ç","C")
    .replace(/[^A-Z0-9]/g,"");
}
function haremMapKey(item){
  const raw=haremNormalize(item?.symbol||item?.sembol||item?.code||item?.kod||item?.title||item?.type||item?.tur||item?.name||item?.isim);
  if(raw.includes("CEYREK"))return "ceyrek";
  if(raw.includes("YARIM"))return "yarim";
  if(raw.includes("CUMHURIYET")||raw==="ATA"||raw.includes("ATALIRA"))return "cumhuriyet";
  if(raw.includes("TAM")||raw.includes("TEKLIRA"))return "tam";
  if(raw.includes("22AYAR")||raw.includes("22BILEZIK")||raw.includes("BILEZIK22"))return "bilezik22";
  if(raw==="GRAM"||raw==="GA"||raw==="HAS"||raw==="HASALTIN"||raw.includes("GRAMALTIN")||raw==="GRAMALTINI")return "gram";
  return null;
}
function haremList(json){
  if(Array.isArray(json))return json;
  if(Array.isArray(json?.data))return json.data;
  if(Array.isArray(json?.prices))return json.prices;
  if(Array.isArray(json?.result))return json.result;
  if(Array.isArray(json?.data?.prices))return json.data.prices;
  if(Array.isArray(json?.data?.items))return json.data.items;
  if(json?.data&&typeof json.data==="object"){
    return Object.entries(json.data)
      .map(([symbol,v])=>v&&typeof v==="object"?{symbol,...v}:null)
      .filter(Boolean);
  }
  return [];
}
function haremPriceValue(item,side){
  const fields=side==="buy"
    ? ["buy","alis","alış","buying","bid","purchase"]
    : ["sell","satis","satış","selling","ask","sale"];
  for(const field of fields){
    if(item?.[field]!==undefined&&item?.[field]!==null){
      const n=parseGoldNumber(item[field]);
      if(n!==null)return n;
    }
  }
  return null;
}

// Direct public Harem Socket.IO feed, shared by all city requests.
let directHaremRows=new Map(), directHaremAt=0, directHaremSocket;
function startDirectHarem(){
  try{
    const {io}=require("socket.io-client");
    directHaremSocket=io("https://socket.haremaltin.com:443",{transports:["websocket"],reconnection:true,reconnectionDelay:5000,reconnectionDelayMax:60000,timeout:10000});
    directHaremSocket.on("price_changed",payload=>{
      let root=payload?.data??payload;
      if(typeof root==="string"){try{root=JSON.parse(root)}catch{return}}
      const rows=Array.isArray(root)?root:root?.code||root?.symbol?[root]:Object.entries(root||{}).map(([code,v])=>v&&typeof v==="object"?{code,...v}:null).filter(Boolean);
      let changed=false;
      for(const row of rows){
        const raw=haremNormalize(row.code||row.symbol||row.kod||row.name);
        const key=({ALTIN:"gram",HASALTIN:"gram",CEYREK:"ceyrek",YARIM:"yarim",TAM:"tam",TEK:"tam",ATA:"cumhuriyet",AYAR22:"bilezik22",BILEZIK:"bilezik22"})[raw]||haremMapKey(row);
        const buy=haremPriceValue(row,"buy"),sell=haremPriceValue(row,"sell");
        if(!key||!(buy>0)||!(sell>0))continue;
        directHaremRows.set(key,{key,name:centralGoldName(key),buy,sell,change:parseGoldNumber(row.change??row.degisim)??0,receivedAt:Date.now()});changed=true;
      }
      if(changed)directHaremAt=Date.now();
    });
    directHaremSocket.on("connect_error",e=>console.error("Direct Harem:",e.message));
  }catch(e){console.error("Direct Harem setup:",e.message)}
}
function directHaremGold(){
  const prices=[...directHaremRows.values()].filter(p=>Date.now()-p.receivedAt<900000).map(({receivedAt,...p})=>p);
  if(!prices.some(p=>p.key==="gram"))return null;
  return {city:"istanbul",verified:true,local:false,central:false,harem:true,sourceName:"Harem Altın",sourceUrl:"https://www.haremaltin.com",updatedAt:new Date(directHaremAt).toISOString(),fetchedAt:new Date(directHaremAt).toISOString(),prices};
}

async function fetchHaremGold(force=false){
  const direct=directHaremGold(); if(direct)return direct;
  const now=Date.now();
  if(!force&&haremCache.data&&now-haremCache.time<HAREM_TTL)return haremCache.data;

  const token=String(process.env.HAREM_API_KEY||"").trim();
  if(token && [...token].some(ch=>ch.charCodeAt(0)>255)){
    haremCache.lastError="HAREM_API_KEY_non_ascii";
    return haremCache.data||null;
  }
  if(!token){
    haremCache.lastError="HAREM_API_KEY_missing";
    return haremCache.data||null;
  }

  try{
    let response=null;
    for(const url of HAREM_GOLD_URLS){
      response=await fetch(url,{
        headers:{
          "Authorization":`Bearer ${token}`,
          "Accept":"application/json",
          "User-Agent":"BugunAltin.com/1.0"
        },
        signal:AbortSignal.timeout(10000)
      });
      if(response.ok)break;
    }

    if(!response?.ok)throw new Error(`harem_http_${response?.status||"network"}`);

    const json=await response.json();
    const items=haremList(json);
    if(!items.length)throw new Error("harem_empty_response");

    const prices=[];
    const seen=new Set();

    for(const item of items){
      const key=haremMapKey(item);
      if(!key||seen.has(key))continue;

      let buy=haremPriceValue(item,"buy");
      let sell=haremPriceValue(item,"sell");
      if(buy===null&&sell===null)continue;

      // Harem bazı sarrafiye ürünlerini 11.71 / 23.41 / 46.65 gibi
      // bin TL ölçeğinde döndürebiliyor. Gram ve bilezik fiyatlarına dokunma;
      // yalnız Çeyrek/Yarım/Tam/Cumhuriyet için küçük değerleri TL'ye çevir.
      if(["ceyrek","yarim","tam","cumhuriyet"].includes(key)){
        if(buy!==null && buy>0 && buy<1000) buy*=1000;
        if(sell!==null && sell>0 && sell<1000) sell*=1000;
      }

      prices.push({
        key,
        name:centralGoldName(key),
        buy:buy??sell??0,
        sell:sell??buy??0,
        change:parseGoldNumber(item?.change??item?.degisim??item?.değişim)??0
      });
      seen.add(key);
    }

    if(!prices.some(p=>p.key==="gram"))throw new Error("harem_missing_gram");

    const data={
      city:"istanbul",
      verified:true,
      local:true,
      central:false,
      harem:true,
      sourceName:"Harem Altın • Hasfiyat API",
      sourceUrl:"https://altinapi.hasfiyat.com/",
      updatedAt:json?.updatedAt||json?.timestamp||json?.data?.updatedAt||new Date().toISOString(),
      fetchedAt:new Date().toISOString(),
      prices
    };

    haremCache={time:now,data,lastError:null};
    return data;
  }catch(error){
    haremCache.lastError=String(error?.message||error);
    console.error("Harem gold:",haremCache.lastError);
    return haremCache.data||null;
  }
}


const CITY_SOURCE_TTL=60_000;
const citySourceCache=new Map();

function htmlText(html){
  return String(html||"")
    .replace(/<script[\s\S]*?<\/script>/gi," ")
    .replace(/<style[\s\S]*?<\/style>/gi," ")
    .replace(/<[^>]+>/g," ")
    .replace(/&nbsp;/gi," ")
    .replace(/&amp;/gi,"&")
    .replace(/\s+/g," ")
    .trim();
}
function sourceNumber(v){
  let s=String(v??"").trim().replace(/[₺\s]/g,"");
  if(!s)return null;

  // Hem TR: 7.193,03 hem EN: 7,193.03 biçimini destekle.
  if(s.includes(",")&&s.includes(".")){
    const lastComma=s.lastIndexOf(",");
    const lastDot=s.lastIndexOf(".");
    if(lastComma>lastDot){
      s=s.replace(/\./g,"").replace(",",".");
    }else{
      s=s.replace(/,/g,"");
    }
  }else if(s.includes(",")){
    const parts=s.split(",");
    if(parts.length===2 && parts[1].length<=2)s=parts[0].replace(/\./g,"")+"."+parts[1];
    else s=s.replace(/,/g,"");
  }else if((s.match(/\./g)||[]).length>1){
    const parts=s.split(".");
    const dec=parts.pop();
    s=parts.join("")+"."+dec;
  }

  const n=Number(s);
  return Number.isFinite(n)?n:null;
}
function sourcePair(text,labelPattern){
  // Ürün adından sonraki kısa bölümü al; "1 gram", "22 ayar" gibi
  // teknik değerleri değil, gerçek para değerlerini seç.
  const rx=new RegExp(labelPattern+"([\\s\\S]{0,260})","i");
  const m=text.match(rx);
  if(!m)return null;

  const candidates=(m[1].match(/[0-9]{1,3}(?:[\.,][0-9]{3})+(?:[\.,][0-9]{1,2})?|[0-9]{3,6}(?:[\.,][0-9]{1,2})?|[0-9]{1,2}(?:[\.,][0-9]{1,3})?/g)||[])
    .map(raw=>({raw,value:sourceNumber(raw)}))
    .filter(x=>Number.isFinite(x.value));

  // Gerçek altın fiyatları yüzlerce/binlerce TL seviyesinde.
  // Gram/adet/ayar bilgilerini elemek için >100 olan ilk iki makul fiyatı seç.
  const money=candidates.filter(x=>x.value>100 && x.value<1000000);

  if(money.length<2)return null;
  return {buy:money[0].value,sell:money[1].value};
}

async function fetchSakaryaPage(){
  const cacheKey="sakarya",now=Date.now(),hit=citySourceCache.get(cacheKey);
  if(hit&&now-hit.time<CITY_SOURCE_TTL)return hit.data;
  try{
    const r=await fetch("https://ceyrekaltinfiyatlari.com/sakarya",{
      headers:{"User-Agent":"BugunAltin.com/1.0","Accept":"text/html"},
      signal:AbortSignal.timeout(10000)
    });
    if(!r.ok)throw new Error(`sakarya_http_${r.status}`);
    const text=htmlText(await r.text());
    const products={
      gram:"Gram Altın",
      bilezik22:"22 Ayar Bilezik",
      ceyrek:"Sakarya Çeyrek Altın(?: \\(2026\\))?",
      yarim:"Yarım Ziynet Altın",
      tam:"Tam Ziynet Altın",
      cumhuriyet:"Ata Altın"
    };
    const prices=[];
    for(const [key,pattern] of Object.entries(products)){
      const p=sourcePair(text,pattern);
      if(p)prices.push({key,name:centralGoldName(key),buy:p.buy,sell:p.sell,change:0});
    }
    const gram=prices.find(p=>p.key==="gram"),ceyrek=prices.find(p=>p.key==="ceyrek");
    if(!gram||!ceyrek)throw new Error("sakarya_parse_failed");
    if(gram.buy<1000||gram.sell<1000||ceyrek.buy<5000||ceyrek.sell<5000)throw new Error("sakarya_price_sanity_failed");
    const data={city:"sakarya",verified:true,local:true,central:false,official:false,sourceName:"ÇeyrekAltınFiyatları • Sakarya Kuyumcu",sourceUrl:"https://ceyrekaltinfiyatlari.com/sakarya",updatedAt:new Date().toISOString(),prices};
    citySourceCache.set(cacheKey,{time:now,data});
    return data;
  }catch(error){
    console.error("Sakarya source:",String(error?.message||error));
    return null;
  }
}

async function fetchIzkoOfficial(){
  const cacheKey="izmir",now=Date.now(),hit=citySourceCache.get(cacheKey);
  if(hit&&now-hit.time<CITY_SOURCE_TTL)return hit.data;
  try{
    const r=await fetch("https://www.izko.org.tr/guncel-kur",{
      headers:{"User-Agent":"BugunAltin.com/1.0","Accept":"text/html"},
      signal:AbortSignal.timeout(10000)
    });
    if(!r.ok)throw new Error(`izko_http_${r.status}`);
    const text=htmlText(await r.text());
    const products={gram:"Gram Altın",bilezik22:"22 Ayar",ceyrek:"Yeni Çeyrek",yarim:"Yeni Yarım",tam:"Yeni Ziynet",cumhuriyet:"Ata Altın"};
    const prices=[];
    for(const [key,pattern] of Object.entries(products)){
      const p=sourcePair(text,pattern);
      if(p&&p.buy>100&&p.sell>100)prices.push({key,name:centralGoldName(key),buy:p.buy,sell:p.sell,change:0});
    }
    if(!prices.some(p=>p.key==="gram"))return null;
    const data={city:"izmir",verified:true,local:true,central:false,official:true,sourceName:"İzmir Kuyumcular Odası",sourceUrl:"https://www.izko.org.tr/guncel-kur",updatedAt:new Date().toISOString(),prices};
    citySourceCache.set(cacheKey,{time:now,data});
    return data;
  }catch(error){
    console.error("IZKO source:",String(error?.message||error));
    return null;
  }
}

async function registryCityGold(city){
  const entry=citySourceRegistry?.[city]||{};
  if(entry.mode==="harem"){
    const h=await fetchHaremGold();
    if(h)return {...h,city,sourceName:entry.sourceName||h.sourceName,local:Boolean(entry.local)};
  }
  if(entry.mode==="sakaryaPage"){
    const s=await fetchSakaryaPage();
    if(s)return s;
  }
  if(entry.mode==="izko"){
    const z=await fetchIzkoOfficial();
    if(z)return z;
  }
  return null;
}

const goldCache=new Map(),GOLD_TTL=30_000;
async function cityGold(city){
 if(city!=="sakarya"){const h=await fetchSakaryaPage();return h?{...h,city,local:false,sourceName:"Çeyrek Altın Fiyatları • Ortak referans veri"}:null;}
 const cfg=siteConfig.cities?.[city];

 if(cfg?.sourceMode==="manual"){
  const names={gram:"Gram Altın",ceyrek:"Çeyrek Altın",yarim:"Yarım Altın",tam:"Tam Altın",cumhuriyet:"Cumhuriyet Altını",bilezik22:"22 Ayar Bilezik"};
  const prices=Object.entries(cfg.prices||{}).filter(([,p])=>Number(p.sell)>0).map(([key,p])=>({key,name:names[key]||key,buy:Number(p.buy)||0,sell:Number(p.sell)||0,change:0}));
  if(prices.length)return{city,verified:false,manual:true,central:false,sourceName:cfg.sourceName||"Panelden girilen yerel fiyat",sourceUrl:cfg.sourceUrl||"",updatedAt:cfg.updatedAt||new Date().toISOString(),prices};
 }

 const registryData=await registryCityGold(city);
 if(registryData)return registryData;

 const src=verifiedSources[city];
 if(src&&cfg?.sourceMode!=="none"){
  const hit=goldCache.get(city);
  if(hit&&Date.now()-hit.time<GOLD_TTL)return hit.data;
  const raw=await src.fetchPrices();
  if(raw&&Array.isArray(raw.prices)&&raw.prices.length){
    const data={city,verified:true,manual:false,central:false,sourceName:cfg?.sourceName||src.sourceName,sourceUrl:cfg?.sourceUrl||src.sourceUrl,updatedAt:raw.updatedAt||new Date().toISOString(),prices:raw.prices};
    goldCache.set(city,{time:Date.now(),data});
    return data;
  }
 }

 const haremFallback=await fetchHaremGold();
 const entry=citySourceRegistry?.[city]||{};
 if(haremFallback){
  let sourceName="Türkiye Geneli Canlı Altın Verisi • Harem Altın";
  if(entry.mode==="izko")sourceName="İZKO canlı sayfası okunamadı • Harem canlı yedek";
  if(entry.mode==="sakaryaPage")sourceName="Sakarya şehir kaynağı erişilemedi • Harem canlı yedek";
  return {...haremFallback,city,local:false,official:false,sourceName};
 }

 const centralFallback=await fetchCentralGold();
 if(centralFallback?.prices?.length){
  let sourceName="Türkiye Geneli Canlı Altın Verisi • Merkezi yedek kaynak";
  if(entry.mode==="izko")sourceName="İZKO ve Harem erişilemedi • Merkezi canlı yedek";
  if(entry.mode==="sakaryaPage")sourceName="Sakarya şehir kaynağı ve Harem erişilemedi • Merkezi canlı yedek";
  return {...centralFallback,city,verified:true,local:false,official:false,sourceName,sourceUrl:centralFallback.sourceUrl||""};
 }
 return null;
}

app.get("/api/city-source",(req,res)=>{
 const city=String(req.query.city||"").toLowerCase();
 if(!CITIES[city])return res.status(400).json({error:"invalid_city"});
 res.json({city,cityName:CITIES[city],...(city==="sakarya"?(citySourceRegistry?.[city]||{}):{mode:"sakaryaPage",local:false,sourceName:"Çeyrek Altın Fiyatları • Ortak referans veri",sourceUrl:"https://ceyrekaltinfiyatlari.com/sakarya"})});
});
app.get("/api/city-sources",(req,res)=>{
 res.set("Cache-Control","public,max-age=300").json(Object.fromEntries(Object.keys(CITIES).map(city=>[city,city==="sakarya"?(citySourceRegistry[city]||{}):{mode:"sakaryaPage",local:false,sourceName:"Çeyrek Altın Fiyatları • Ortak referans veri",sourceUrl:"https://ceyrekaltinfiyatlari.com/sakarya"}])));
});


app.get("/api/harem-status",async(req,res)=>{
 const data=await fetchHaremGold();
 res.json({
  configured:Boolean(process.env.HAREM_API_KEY),
  live:Boolean(data?.prices?.length),
  source:data?.sourceName||"Harem Altın • Hasfiyat API",
  updatedAt:data?.fetchedAt||null,
  cacheSeconds:HAREM_TTL/1000,
  lastError:haremCache.lastError
 });
});

const goldHistoryCache=new Map();
app.get("/api/gold-history",async(req,res)=>{
 const days=Number(req.query.days||1);
 if(![1,7,30,365].includes(days))return res.status(400).json({error:"invalid_range"});
 const hit=goldHistoryCache.get(days);
 if(hit&&Date.now()-hit.time<300000)return res.json(hit.data);
 const token=String(process.env.HAREM_API_KEY||"").trim();
 if(!token)return res.status(503).json({error:"history_key_missing"});
 try{
  const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"});
  const url=new URL("https://api.hasfiyat.com/api/prices/history");
  url.search=new URLSearchParams({source:"harem",symbol:"KÜLÇE ALTIN",period:days<=7?"1h":"1d",from:date.format(new Date(Date.now()-days*86400000)),to:date.format(new Date())}).toString();
  const response=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error("history_http_"+response.status);
  const raw=await response.json();
  const points=(Array.isArray(raw.data)?raw.data:[]).map(p=>({t:Number(p.ts)||Date.parse(p.timestamp||p.time),v:Number(p.close)})).filter(p=>Number.isFinite(p.t)&&Number.isFinite(p.v)&&p.v>0).sort((a,b)=>a.t-b.t);
  if(!points.length)throw Error("history_empty");
  const data={points,source:"Harem Altın • Hasfiyat (külçe altın, gram başına ham satış)",partialLastBar:Boolean(raw.partialLastBar)};
  goldHistoryCache.set(days,{time:Date.now(),data});res.json(data);
 }catch(e){res.status(502).json({error:String(e.message||"history_unavailable")});}
});
app.get("/api/gold",async(req,res)=>{
 const force=req.query.refresh==="1"&&validSession(req);
 let data=await fetchSakaryaPage();
 if(!data)data=await fetchCentralGold(force);
 if(!data)return res.status(503).json({error:"live_gold_unavailable",haremConfigured:Boolean(process.env.HAREM_API_KEY),centralConfigured:Boolean(process.env.GOLD_API_KEY)});
 res.set("Cache-Control","public,max-age=30,stale-while-revalidate=300").json(data);
});
app.get("/api/prices",async(req,res)=>{const city=String(req.query.city||"").toLowerCase();if(!CITIES[city])return res.status(400).json({error:"invalid_city"});try{const d=await cityGold(city);if(!d)return res.status(404).json({city,verified:false,error:"source_not_configured"});res.set("Cache-Control","public,max-age=15").json(d)}catch{res.status(502).json({error:"source_unavailable"})}});

let fxCache={time:0,data:null};const FX_TTL=5*60_000;
function tag(block,name){const m=block.match(new RegExp(`<${name}>([^<]*)</${name}>`,"i"));return m?m[1].trim():""}
async function tcmb(){
 if(fxCache.data&&Date.now()-fxCache.time<FX_TTL)return fxCache.data;
 const r=await fetch("https://www.tcmb.gov.tr/kurlar/today.xml",{headers:{"User-Agent":"BugunAltin.com/1.0"}});if(!r.ok)throw new Error("tcmb");
  const xml=await r.text();
 const rates=[];let m;const re=/<Currency\b[^>]*CurrencyCode="([A-Z]{3})"[^>]*>([\s\S]*?)<\/Currency>/gi;
 while((m=re.exec(xml))){
  const buy=Number(tag(m[2],"ForexBuying"));
  const sell=Number(tag(m[2],"ForexSelling"));

  if(Number.isFinite(buy)&&Number.isFinite(sell)){
    rates.push({
      code:m[1],
      name:tag(m[2],"Isim")||m[1],
      buy,
      sell
    });
  }
}
 const dm=xml.match(/Tarih_Date[^>]*Tarih="([^"]+)"/i),data={sourceName:"TCMB",updatedAt:new Date().toISOString(),displayDate:dm?.[1]||"",rates};fxCache={time:Date.now(),data};return data;
}


let marketFxCache={time:0,data:null};const MARKET_FX_TTL=60_000;
function marketFxSymbol(item){
  const raw=String(
    item?.symbol ??
    item?.sembol ??
    item?.code ??
    item?.kod ??
    item?.currency ??
    item?.title ??
    item?.name ??
    item?.isim ??
    ""
  )
  .toUpperCase()
  .trim()
  .replace(/\s/g,"")
  .replace(/[\\/_-]/g,"");

  if(!raw) return null;

  const pair=raw.match(/^([A-Z]{3})TRY$/);
  if(pair) return pair[1];

  if(/^[A-Z]{3}$/.test(raw)) return raw;

  const names={
    DOLAR:"USD",
    EURO:"EUR",
    STERLIN:"GBP",
    POUND:"GBP",
    ISVICREFRANGI:"CHF",
    YEN:"JPY"
  };

  for(const [name,code] of Object.entries(names)){
    if(raw.includes(name)) return code;
  }

  return null;
}

async function marketFx(){
  if(marketFxCache.data&&Date.now()-marketFxCache.time<MARKET_FX_TTL)return marketFxCache.data;
  const token=String(process.env.DOVIZ_API_KEY||"").trim()||String(process.env.HAREM_API_KEY||"").trim();
  if(!token)throw new Error("DOVIZ_API_KEY_missing");

 const urls=[
    "https://api.hasfiyat.com/api/prices?source=doviz-api",
    "https://api.hasfiyat.com/api/prices?source=doviz"
  ];
  let r=null;
  for(const url of urls){
    r=await fetch(url,{
      headers:{
        "Authorization":`Bearer ${token}`,
        "Accept":"application/json",
        "User-Agent":"BugunAltin.com/1.0"
      },
      signal:AbortSignal.timeout(10000)
    });
    if(r.ok)break;
  }
  if(!r?.ok)throw new Error(`market_fx_http_${r?.status||"network"}`);

  const json=await r.json();
  const items=haremList(json);
  if(!items.length)throw new Error("market_fx_empty_response");

  const rates=[],seen=new Set();
  for(const item of items){
    const code=marketFxSymbol(item);
    if(!code||seen.has(code))continue;
    const buy=haremPriceValue(item,"buy"),sell=haremPriceValue(item,"sell");
    if(buy===null&&sell===null)continue;
    rates.push({code,name:code,buy:buy??sell??0,sell:sell??buy??0});
    seen.add(code);
  }
  if(!rates.length)throw new Error("market_fx_symbols_missing");
  const data={
    sourceName:"Kapalıçarşı / Serbest Piyasa",
    provider:"Hasfiyat Döviz API",
    updatedAt:json?.updatedAt||json?.timestamp||json?.data?.updatedAt||new Date().toISOString(),
    rates
  };
  marketFxCache={time:Date.now(),data};
  return data;
}

app.get("/api/market-fx-status",async(req,res)=>{
  try{
    const data=await marketFx();
    res.json({live:true,source:data.sourceName,provider:data.provider,updatedAt:data.updatedAt,rates:data.rates});
  }catch(error){
    res.status(503).json({live:false,error:String(error?.message||error)});
  }
});

app.get("/api/fx",async(req,res)=>{
  try{
    const official=await tcmb();
    let market=null;
    try{market=await marketFx()}catch(error){console.error("Kapalıçarşı FX:",String(error?.message||error))}
    res.set("Cache-Control","public,max-age=60").json({
      sourceName:"TCMB + Kapalıçarşı",
      updatedAt:new Date().toISOString(),
      displayDate:official.displayDate,
     rates:market?.rates?.length ? market.rates : official.rates,
      tcmb:official,
      market
    });
  }catch(error){
  console.error("TCMB ERROR:", error);
  res.status(502).json({
    error:"tcmb_unavailable",
    detail:String(error?.message||error)
  });
}
});


function hav(a,b,c,d){const R=6371,p=Math.PI/180,x=(c-a)*p,y=(d-b)*p,u=Math.sin(x/2)**2+Math.cos(a*p)*Math.cos(c*p)*Math.sin(y/2)**2;return 2*R*Math.asin(Math.sqrt(u))}
app.get("/api/reverse-geocode",(req,res)=>{const lat=Number(req.query.lat),lon=Number(req.query.lon);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<35||lat>43||lon<25||lon>46)return res.status(400).json({error:"invalid_coordinates"});let best=null,dist=1e9;for(const [slug,[a,b]] of Object.entries(CENTERS)){const d=hav(lat,lon,a,b);if(d<dist){dist=d;best=slug}}res.json({citySlug:best,cityName:CITIES[best],approximate:true})});
app.get("/api/source-status",(req,res)=>res.json(Object.fromEntries(Object.keys(CITIES).map(c=>{const cfg=siteConfig.cities?.[c];return[c,{configured:Boolean(verifiedSources[c])||cfg?.sourceMode==="manual",mode:cfg?.sourceMode||"none",name:cfg?.sourceName||verifiedSources[c]?.sourceName||null}]}))));
app.get("/health",(req,res)=>res.json({ok:true,time:new Date().toISOString(),goldApiConfigured:Boolean(process.env.GOLD_API_KEY),goldCacheAgeSeconds:centralGoldCache.time?Math.round((Date.now()-centralGoldCache.time)/1000):null}));

app.use((req,res,next)=>{if(!siteConfig.site.maintenance)return next();if(req.path.startsWith("/admin")||req.path.startsWith("/api/admin")||req.path==="/health")return next();res.status(503).send(simplePage("Bakımdayız","<p>Site kısa süreli bakım çalışmasındadır.</p>"))});
app.get("/",(req,res)=>res.send(renderHome("istanbul",true)));
app.get("/altin-gundemi",(req,res)=>res.send(renderSeoIndex()));
app.get("/altin-gundemi/:slug",(req,res)=>{
 const post=loadSeoPosts().find(p=>p.slug===req.params.slug);
 if(!post)return res.status(404).send(simplePage("İçerik bulunamadı","İçerik bulunamadı","Bu piyasa özeti mevcut değil."));
 res.send(renderSeoPost(post));
});
app.get("/haberler",(req,res)=>{
 const category=String(req.query.kategori||"");
 res.send(renderNewsIndex(["altin","doviz","borsa","kripto","ekonomi"].includes(category)?category:""));
});
app.get("/haberler/:slug",(req,res)=>{
 const post=loadSeoPosts().find(p=>p.slug===req.params.slug);
 const page=renderNewsPost(post);
 if(!page)return res.status(404).send(simplePage("Haber bulunamadı","<p>Bu haber yayında değil veya mevcut değil.</p>"));
 res.send(page);
});
app.get("/api/ai-seo-status",(req,res)=>{
 const k=String(process.env.OPENAI_API_KEY||process.env.OPENAI_KEY||"").trim(),gh=ghEnv();
 res.json({enabled:AI_SEO_ENABLED,configured:Boolean(k),model:AI_SEO_MODEL,fallbackModel:AI_SEO_FALLBACK_MODEL,autoContent:seoAutomationEnabled(),githubPersistence:Boolean(gh.token&&gh.owner&&gh.repo),postCount:loadSeoPosts().length});
});
app.get("/api/admin/seo-posts",requireAdmin,(req,res)=>{
 const posts=loadSeoPosts().sort((a,b)=>new Date(b.updatedAt||b.publishedAt)-new Date(a.updatedAt||a.publishedAt));
 res.json({posts,automation:{enabled:Boolean(siteConfig.seoAutomation?.enabled),mode:siteConfig.seoAutomation?.mode||"auto"}});
});
app.get("/api/admin/news",requireAdmin,(req,res)=>{
 res.json({posts:loadSeoPosts().map(normalizeNewsPost).sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt))});
});
app.post("/api/admin/news",requireAdmin,async(req,res)=>{
 const now=new Date().toISOString();
 const candidate={...req.body,id:crypto.randomUUID(),slug:slugify(req.body?.slug||req.body?.title),sourceType:"manual",publishedAt:req.body?.status==="published"?now:null,updatedAt:now};
 const checked=validateNewsInput(candidate);
 if(!checked.ok)return res.status(400).json({error:"invalid_news",details:checked.errors});
 const posts=loadSeoPosts();posts.push(checked.value);saveSeoPosts(posts);
 const githubCommitted=await persistSeoPostsToGithub(posts);
 res.status(201).json({ok:true,post:checked.value,githubCommitted});
});
app.put("/api/admin/news/:id",requireAdmin,async(req,res)=>{
 const posts=loadSeoPosts(),i=posts.findIndex(p=>p.id===req.params.id);
 if(i<0)return res.status(404).json({error:"news_not_found"});
 const old=normalizeNewsPost(posts[i]);snapshotSeoPost(old,"news-manual-edit");
 const now=new Date().toISOString();
 const candidate={...old,...req.body,id:old.id,slug:slugify(req.body?.slug||old.slug||req.body?.title||old.title),publishedAt:req.body?.status==="published"?(old.publishedAt||now):old.publishedAt,updatedAt:now};
 const checked=validateNewsInput(candidate);
 if(!checked.ok)return res.status(400).json({error:"invalid_news",details:checked.errors});
 posts[i]=checked.value;saveSeoPosts(posts);
 const [githubCommitted]=await Promise.all([persistSeoPostsToGithub(posts),persistSeoHistoryToGithub()]);
 res.json({ok:true,post:checked.value,githubCommitted});
});
app.put("/api/admin/seo-automation",requireAdmin,async(req,res)=>{
 siteConfig.seoAutomation={enabled:Boolean(req.body?.enabled),mode:req.body?.mode==="manual"?"manual":"auto"};
 saveLocal(safeConfig(siteConfig));let githubCommitted=false;try{githubCommitted=await persistConfig(siteConfig)}catch(e){console.error("SEO automation config:",e.message)}
 res.json({ok:true,automation:siteConfig.seoAutomation,githubCommitted});
});
app.put("/api/admin/seo-posts/:id",requireAdmin,async(req,res)=>{
 const posts=loadSeoPosts(),i=posts.findIndex(p=>p.id===req.params.id);if(i<0)return res.status(404).json({error:"seo_post_not_found"});
 const old=posts[i];snapshotSeoPost(old,"manual-edit");
 const title=text(req.body?.title,150).trim(),description=text(req.body?.description,300).trim();
 const body=Array.isArray(req.body?.body)?req.body.body.map(v=>text(v,4000).trim()).filter(Boolean).slice(0,12):[];
 if(title.length<10||description.length<30||body.length<2)return res.status(400).json({error:"invalid_seo_content"});
 posts[i]={...old,title,description,body,updatedAt:new Date().toISOString(),manualEdited:true};saveSeoPosts(posts);await Promise.all([persistSeoPostsToGithub(posts),persistSeoHistoryToGithub()]);
 res.json({ok:true,post:posts[i]});
});
app.get("/api/admin/seo-posts/:id/history",requireAdmin,(req,res)=>{
 const history=loadSeoHistory().filter(x=>x.postId===req.params.id).sort((a,b)=>new Date(b.savedAt)-new Date(a.savedAt));res.json({history});
});
app.post("/api/admin/seo-history/:historyId/restore",requireAdmin,async(req,res)=>{
 const item=loadSeoHistory().find(x=>x.historyId===req.params.historyId);if(!item)return res.status(404).json({error:"history_not_found"});
 const posts=loadSeoPosts(),i=posts.findIndex(p=>p.id===item.postId);if(i>=0)snapshotSeoPost(posts[i],"before-restore");
 const restored={...clone(item.post),updatedAt:new Date().toISOString(),restoredFrom:item.historyId};if(i>=0)posts[i]=restored;else posts.push(restored);saveSeoPosts(posts);await Promise.all([persistSeoPostsToGithub(posts),persistSeoHistoryToGithub()]);res.json({ok:true,post:restored});
});
app.post("/api/admin/seo-regenerate-current",requireAdmin,async(req,res)=>{
 try{
   const slot=slotForHour(trHour(new Date()));
   const post=await ensureSeoPost(slot,true);
   await persistSeoHistoryToGithub();
   res.json({ok:true,regenerated:true,slot,aiGenerated:Boolean(post?.aiGenerated),post});
 }catch(error){
   res.status(500).json({ok:false,error:String(error?.message||error)});
 }
});
app.post("/api/admin/seo-regenerate-today",requireAdmin,async(req,res)=>{
 try{
   const now=new Date(),current=slotForHour(trHour(now)),slots=["sabah","oglen","aksam","gece"];
   const currentIndex=slots.indexOf(current),targets=currentIndex>=0?slots.slice(0,currentIndex+1):[current];
   const results=[];
   for(const slot of targets){
     const post=await ensureSeoPost(slot,true);
     results.push({slot,aiGenerated:Boolean(post?.aiGenerated),id:post?.id,title:post?.title});
   }
   await persistSeoHistoryToGithub();
   res.json({ok:true,dayKey:trDayKey(now),results});
 }catch(error){
   res.status(500).json({ok:false,error:String(error?.message||error)});
 }
});

app.post("/api/admin/seo-generate",requireAdmin,async(req,res)=>{
 const slot=["sabah","oglen","aksam","gece"].includes(req.body?.slot)?req.body.slot:slotForHour(trHour(new Date()));
 const post=await ensureSeoPost(slot,true);
 if(!post)return res.status(503).json({error:"seo_post_generation_failed"});
 res.json({ok:true,post});
});
for(const productSlug of Object.keys(GOLD_SEO_PRODUCTS)){
 app.get(`/:city-${productSlug}`,(req,res,next)=>{
  const page=renderCityProductPage(req.params.city,productSlug);
  if(page)return res.send(page);
  next();
 });
}
app.get("/:city-:goldType",(req,res,next)=>{
  const citySlug=req.params.city;
  const productSlug=req.params.goldType;

  const page=renderCityProductPage(citySlug,productSlug);

  if(page)return res.send(page);

  next();
});
app.get("/:goldType",(req,res,next)=>{
  const page=renderProductPage(req.params.goldType);
  if(page)return res.send(page);
  next();
});
app.get("/:city-altin-fiyatlari",(req,res,next)=>CITIES[req.params.city]?res.send(renderHome(req.params.city)):next());
app.get("/hakkimizda",(req,res)=>res.send(simplePage(siteConfig.pages.aboutTitle,`<p>${plainTextHtml(siteConfig.pages.aboutBody)}</p>`)));
app.get("/gizlilik",(req,res)=>res.send(simplePage(siteConfig.pages.privacyTitle,`<p>${plainTextHtml(siteConfig.pages.privacyBody)}</p>`)));
app.get("/kullanim-sartlari",(req,res)=>res.send(simplePage(siteConfig.pages.termsTitle,`<p>${plainTextHtml(siteConfig.pages.termsBody)}</p>`)));
app.use((req,res)=>res.status(404).send(simplePage("Sayfa bulunamadı","<p>Aradığınız sayfa mevcut değil.</p>")));
runSeoScheduler();
setInterval(runSeoScheduler,15*60*1000);

app.listen(PORT,()=>console.log(`AltınNeKadar.com.tr http://localhost:${PORT}`));
