const labels = {
  chat:['知识库对话','Knowledge chat'],chatHelp:['与星伴一起查找原文、比较线索，并继续追问。','Find original notes, compare evidence and keep exploring with Orbit.'],
  models:['模型与 Agent 配置','Models & agents'],modelsHelp:['选择本角色的推理方式，为其他产品连接知识库。','Choose how this role processes questions and connect external agents.'],
  askOrbit:['与这篇笔记对话','Chat with this note'],
  runtimeChannels:['本地模型与 Agent 渠道','Local models & agent channels'],
  runtimeDocs:['官方设置说明','Official setup guide'],runtimeHarness:['只读笔记工具与本机推理','Read-only note tools and local inference'],
  runtimeLM:['通过本机兼容 API 阅读笔记','Read notes through a local compatible API'],runtimeOllama:['检测本机权重，按笔记提问','Detect local weights and ask about a note'],
  setupGuide:['开始使用','Getting started'], setupIntro:['先打开自己的笔记，再选择要连接的来源。','Start with your notes, then choose the sources you want to connect.'],
  setupVault:['当前知识库','Current vault'], setupConnect:['连接与定时检查','Connections & scheduled checks'], setupCheck:['检查授权','Check sign-in'],
  setupModels:['模型与助手','Models & assistants'], setupRecheck:['重新检测','Detect again'], setupDone:['进入工作区','Open workspace'],
  askModel:['询问本地模型','Ask a local model'], askSend:['提问','Ask'], setupModelSelect:['本机模型','Installed model'],
  askPrompt:['你想从这篇笔记中了解什么？','What would you like to know about this note?'],
  askPrivacy:['仅把当前笔记的前 6,000 个字符发送给所选本机推理服务。','Only the first 6,000 characters of this note go to the selected model server on this computer.'],
  setupMcp:['复制 MCP 配置','Copy MCP configuration'], setupLanguage:['语言','Language'],setupLibrary:['打开知识库','Open library'],

  contacts:['人脉宇宙','People Universe'],contactsHelp:['从一个名字出发，沿着引荐与合作，重访彼此交会的时刻。','Start with a name. Follow an introduction or a collaboration back to where your paths crossed.'],
  byRelation:['按关系','Relationships'],byOrgType:['按组织类型','Organization types'],contactDimension:['人脉分类方式','Group contacts by'],
  contactSearch:['搜索人名、别名或机构','Find a person, alias or organization'],includeReferences:['含资料人物','Include reference profiles'],
  fileActivity:['同步明细','File activity'],
  original:['原文','Original text'],description:['记录说明','Record notes'],
  manage:['管理','Manage'],finishManage:['完成','Done'],recordTrash:['记录回收站','Record trash'],restoreSelected:['恢复所选','Restore selected'],
  artifacts:['产出物','Files'],artifactsHelp:['按类型查看原文件、对话来源和同步状态','Browse deliverables by type, conversation and availability'],
  exportContent:['导出内容','Export content'],chatFiles:['对话产出物','Conversation files'],fileIndex:['本机文件索引','Local file index'],
  watchFolders:['同步目录','Watched folders'],addFile:['添加文件','Add files'],scanFiles:['检查文件','Check files'],
  fileSearch:['搜索文件名','Search filenames'],selectMatches:['全选筛选结果','Select all matches'],fileTrash:['产出物回收站','File trash'],
  manageFiles:['管理文件链接','Manage file links'],glass:['半透明玻璃效果','Translucent glass'],addFolder:['添加目录','Add folder'],
  watchHelp:['每 30 分钟检查一次。关闭目录后停止发现新文件，已有链接仍可访问。','Checked every 30 minutes. Turning off a folder stops discovery and keeps existing links available.'],
  localPath:['本机完整路径','Full local path'],confirmFile:['确认','Confirm'],allSections:['全选章节','Select all sections'],
  fileFormat:['文件格式','File format'],copySelected:['复制所选正文','Copy selected text'],saveExport:['导出文件','Export file'],
  checkingTencent:['检查授权并按需续期','Checking and renewing authorization'],awaitTencent:['等待腾讯官方确认，随后继续本次任务','Waiting for Tencent approval to resume this transfer'],
  app:['CosmoSelf｜我为宇宙','CosmoSelf'], brandSubtitle:['知识与人脉星图','Notes & people'],
  all:['全部记录','All records'], library:['本地知识库','Local Library'],
  favorites:['已收藏','Favorites'], sync:['渠道与同步','Channels & sync'], work:['穿越通道','Portals'],
  obsidianHelp:['阅读来自 Obsidian 的本地笔记。','Read the local notes from your Obsidian vault.'],
  openingReplay:['重播宇宙开场','Replay universe opening'],openingSkip:['跳过开场','Skip intro'],
  channels:['信息渠道','Sources'], folders:['文件夹','Folders'], allFolders:['全部文件夹','All folders'],
  local:['本机运行','Local service'], disconnected:['连接中断','Service offline'], syncNow:['立即同步','Sync now'],
  newRecord:['新建记录','New record'], search:['搜索标题、正文或标签','Search titles, text or tags'],
  meetingStart:['会议时间（本机时区）','Meeting time (local time)'],
  manualRecord:['手动记录','Manual record'], trash:['回收站','Trash'],
  trashHelp:['恢复之前移除的本地记录','Restore records previously removed from this library'],
  noTrash:['回收站为空','Trash is empty'], restoreRecord:['恢复','Restore'],
  removeRecord:['移至回收站','Move to Trash'], removedAt:['移除时间','Removed'],
  removeHelp:['这条记录会移入回收站，可以恢复到本地知识库的原位置。','This record moves to Trash. You can restore it to its original location in your local library.'],
  trashed:['已移至回收站','Moved to Trash'], restored:['已恢复到原位置','Restored to original location'],
  kind:['记录类型','Record type'], allKinds:['全部类型','All types'], meeting:['会议','Meeting'],
  conversation:['对话','Conversation'], note:['笔记','Note'], dateFilter:['时间范围','Date range'],
  allDates:['所有时间','Any time'], today:['今天','Today'], week:['最近 7 天','Last 7 days'],
  month:['最近 30 天','Last 30 days'], sort:['排序','Sort'], newest:['时间倒序','Newest first'],
  oldest:['时间正序','Oldest first'], updated:['最近更新','Last updated'], records:['记录','Records'],
  more:['加载更多','Load more'], selectRecord:['选择一条记录','Select a record'],
  selectHelp:['在列表中点开笔记、会议或对话。','Open a note, meeting, or conversation from the list.'],
  favorite:['收藏','Favorite'], unfavorite:['取消收藏','Unfavorite'], edit:['编辑','Edit'],
  copy:['复制给 AI','Copy for AI'], openSource:['打开来源','Open source'], openObsidian:['在 Obsidian 中打开','Open in Obsidian'],
  save:['保存','Save'], cancel:['取消','Cancel'], title:['标题','Title'], create:['创建','Create'],
  import:['导入记录','Import export'], noRecords:['没有符合条件的记录。','No matching records.'],
  loading:['正在读取…','Loading…'], status:['状态','Status'], sourceTime:['来源时间','Source time'],
  fileTime:['文件时间','File time'], updatedTime:['更新','Updated'], syncedTime:['最近同步','Last synced'],
  summary:['总结','Summary'], transcript:['逐字稿','Transcript'], todos:['待办','Action items'],
  answer:['最后一条答复','Latest reply'], content:['全文','Full record'], noteContent:['正文','Note'],
  links:['链接与属性','Links & properties'], backlinks:['反向链接','Backlinks'], properties:['属性','Properties'],
  find:['在当前内容中查找','Find in this section'], previous:['上一处匹配','Previous match'],
  next:['下一处匹配','Next match'], fullSearch:['全文检索','Search full text'], noSection:['来源未提供这部分内容。','The source did not provide this section.'],
  unsupportedLink:['知识库中找不到这篇链接笔记。','The linked note was not found in this vault.'],
  selectLink:['找到多篇同名笔记，请选择。','More than one note matches. Choose one.'],
  noLinks:['没有找到反向链接。','No backlinks were found.'], tags:['标签','Tags'],
  saved:['已保存到本地知识库','Saved to local library'], copied:['已复制','Copied'],
  copyFail:['剪贴板不可用，可以选中正文复制。','Clipboard unavailable. Select the text to copy it.'],
  discard:['放弃尚未保存的修改？','Discard unsaved changes?'], syncQueued:['同步检查已启动','Sync check started'],
  activeChannels:['同步渠道','Connected channels'], availableConnections:['扩展接入','Connectors'],
  checking:['同步中','Checking'], ok:['已连接','Connected'], partial:['部分同步','Partial'],
  error:['同步失败','Sync failed'], auth:['待授权','Authorization required'], manual:['可导入','Import available'],
  ready:['待检查','Awaiting check'], auto:['自动归档','Auto archive'], reserved:['接口预留','Connector ready'],
  importError:['请选择不超过 32 MB 的 JSON 文件。','Choose a JSON file of 32 MB or less.'],
  zone:['本机时区','Local time'], genericError:['操作未完成，请稍后重试。','The action failed. Try again.'],
  feishu:['飞书会议','Feishu Meetings'], tencent:['腾讯会议','Tencent Meeting'],
  allHelp:['沿时间线，重访一次对话、一场会议或一篇笔记。','Revisit a conversation, a meeting or a note along your timeline.'],
  libraryHelp:['翻开文件夹，阅读或续写保存在本机的笔记。','Open a folder to read your notes on this computer and pick up where you left off.'],
  favoritesHelp:['为值得重读的记录点一颗星。','A star marks the records you want to revisit.'],
  sourceHelp:['按记录时间浏览此渠道的归档','Browse records captured from this source'],
  syncHelp:['查看发现的内容、处理进度和归档结果','Track discovered records, progress and archive results'],
  disappear:['这篇笔记已移动或删除。','This note was moved or deleted.'],
  syncLocal:['已接入的自动来源每 30 分钟检查。登录 Mac 后自动打开宇宙，每天 09:00 在后台检查桌面应用。ChatGPT 自动归档需桌面端保持登录。','Connected sources are checked every 30 minutes. Your universe opens at Mac sign-in. A daily background check runs at 09:00. ChatGPT archiving requires a signed-in desktop app.'],
  syncInterval:['检查间隔','Check interval'], integrationHelp:['接入说明','Integration notes'],
  syncHealthy:['没有新的可归档内容','No new records'], pendingAuth:['飞书 CLI 用户授权缺失或已失效','Feishu CLI authorization is missing or expired'],
  graph:['我的宇宙','My Universe'], graphHelp:['每篇笔记都是一颗星。沿着连线，看见想法如何相遇。','Each note is a star. Follow the links to see where your ideas meet.'],
  globalGraph:['全局','Global'], localGraph:['局部图谱','Local graph'], graphSearch:['搜索并定位节点','Find a graph node'],
  graphScope:['图谱范围','Graph scope'], graphDepth:['局部关系深度','Local link depth'],
  skyGuide:['星图图例','Map key'], skyScale:['星系越大，收录的笔记越多。单颗星球的大小取决于笔记文件大小，标题大小取决于当前视图的关系数。','Galaxy size shows the number of notes. Planet size reflects note file size. Larger titles have more connections in this view.'],
  skySpiral:['螺旋星系','Spiral galaxy'], skyFolder:['知识库文件夹','Vault folder'],
  skyDisc:['侧视星系','Edge-on galaxy'], skySource:['同步渠道','Sync source'],
  skyCluster:['球状星团','Globular cluster'], skySubfolder:['子文件夹','Subfolder'],
  skyPlanet:['星球','Planet'], skyKinds:['单星是笔记，带环的是会议，伴星标记对话。','A single planet is a note, a ring marks a meeting, and a companion marks a conversation.'],
  skyFlow:['关系光流','Light pulses'], skyFlowMeaning:['光点沿引用方向传播，互引可双向传播。金色虚线两端会合，表示会议对应。','Light follows link direction. Reciprocal links carry light both ways. Signals meet along gold dashed lines for matched meetings.'],
  skyMeteor:['更新流星','Update meteor'], skyMeteorMeaning:['指向过去 24 小时在本机更新的笔记或其所在星系。','Points to a note modified locally in the last 24 hours, or its cluster.'],
  skyCredits:['哈勃影像来源','Hubble image credits'], skyImageTreatment:['已缩放、裁切并融合边缘','Resized, cropped and feathered'],
  skyMotion:['星图动效','Map motion'], skyPause:['暂停动效','Pause motion'], skyPlay:['开启动效','Enable motion'],
  graphDepthOne:['一层关系','1 hop'],graphDepthTwo:['两层关系','2 hops'],
  graphFit:['适合窗口','Fit to window'], isolated:['显示孤立节点','Show isolated nodes'], zoomIn:['放大','Zoom in'], zoomOut:['缩小','Zoom out'],
  graphEmpty:['这个范围没有可显示的关系。试试打开孤立节点。','No links in this view. Try showing isolated notes.'],
  graphPick:['选择一个节点','Select a node'], graphPickHelp:['点击图中的节点，或搜索笔记标题。','Select a graph node or search for a title.'],
  graphLocalHelp:['选择一篇笔记后查看它的直接关系。','Select a note to see its immediate connections.'],
  graphRelated:['相连的笔记','Connected notes'], graphNoLinks:['这个节点没有直接关联。','This note has no direct links.'],
  graphTooFew:['没有匹配的节点。','No matching nodes.'], openRecord:['打开记录','Open record'],
  matchEdge:['会议对应','Meeting match'],
  meetings:['会议对应','Meeting matches'], meetingsHelp:['按来源核对平台记录与本地会议笔记','Match platform records to your local meeting notes'],
  meetingLinks:['会议关联状态','Meeting match status'], meetingSearch:['搜索会议标题或日期','Search by title or date'],
  platformRecord:['平台记录','Platform record'], localRecord:['本地记录','Local record'],
  meetingAll:['全部','All'], meetingMatched:['已对应','Matched'], meetingUnmatched:['待对应','Unmatched'], localOnly:['仅历史与笔记','Historical & notes only'],
  meetingEmpty:['没有符合条件的会议记录。','No matching meeting records.'],
  linkMeeting:['关联会议','Link meeting'], unlinkMeeting:['解除关联','Unlink meeting'],
  meetingPick:['请选择要配对的记录。','Choose a record to link.'],
  linkedSuccess:['会议关联已保存','Meeting match saved'], unlinkSuccess:['会议关联已解除','Meeting match removed'],
  confirmUnlink:['解除这两条记录的关联？','Remove the link between these records?'],
  same_source:['同一来源 ID 或链接','Same source ID or link'], same_title_date:['同日期、同标题','Same date and title'],
  manualMatch:['手动确认','Manually confirmed'], needsReview:['有待确认的候选','Review suggested matches'],
  history:['会议历史','Meeting history'], historyHelp:['从本地笔记中回看会议发言与待办','Revisit meeting excerpts and action items from your local notes'],
  excerpt:['发言节选','Speaker excerpts'], references:['资料来源','Source material'],
  historyNotice:['来自已有语料，保留本人发言节选。','From the existing corpus. Includes the recorded speaker excerpts.'],
  syncRange:['补同步范围','Backfill range'], listing:['正在查找记录','Finding records'], reading:['正在读取与写入','Reading and archiving'],
  syncOverview:['同步进度','Sync progress'], expandSources:['更多数据接口','More data connections'],
  syncCenter:['同步任务','Sync tasks'], syncActivity:['记录明细','Record activity'], syncBatch:['同步批次','Sync batch'],
  syncLatest:['进行中／最近一次','Current / latest run'], syncFull:['最近一次全量同步','Last full backfill'],
  syncSource:['渠道','Source'], syncAllSources:['全部渠道','All sources'], syncStartAll:['同步全部渠道','Sync all sources'],
  syncAllHistory:['全部历史','All available history'], syncSearch:['搜索记录标题','Search record titles'],
  syncFound:['已发现','Discovered'], syncActive:['排队／处理中','Queued / in progress'], syncSaved:['已写入本地知识库','Saved to local library'],
  syncReview:['需关注','Needs attention'], syncCurrent:['正在处理','In progress'], syncWait:['等待处理','Queued'],
  syncUnchanged:['已是最新','Up to date'], syncPartial:['部分内容已归档','Partially archived'],
  limited:['接口额度已达上限','Source quota reached'],
  syncMetadata:['已归档会议信息','Meeting details archived'], syncBlocked:['等待授权','Authorization required'],
  syncEmptyContent:['无可读正文','No readable content'], syncUnfinished:['未完成','Incomplete'],
  syncError:['处理失败','Failed'], syncDeskWait:['等待 ChatGPT 桌面任务领取','Waiting for the ChatGPT desktop job'],
  syncFollowup:['后续同步已排队','Follow-up sync queued'], syncNoActive:['没有正在处理的任务','No active transfers'],
  syncLatestStats:['以下为各渠道最近一轮结果。','Showing the latest result from each source.'],
  syncLastCheck:['检查时间','Checked'],
  syncEmpty:['当前范围没有可显示的记录。','No records match these filters.'],
  syncPrev:['上一页','Previous'], syncNext:['下一页','Next'],
  scanMeetings:['查找会议记录','Finding meetings'], scanRecords:['查找云录制','Finding cloud recordings'],
  scanMinutes:['查找纪要与逐字稿','Finding notes and transcripts'], scanChats:['查找历史对话','Finding conversation history'],
  scanLarkContent:['核对正文和来源时间','Verifying content and source times'],
  minutesCreated:['妙记创建时间','Minutes creation time'],
  missingArtifacts:['来源暂未提供完整产物','Some source artifacts are not available'],
  appearance:['外观与语言','Appearance & language'], interfaceLanguage:['界面语言','Interface language'],
  colorTheme:['界面配色','Color theme'], close:['关闭','Close'], upload:['上传至来源','Uploaded to source'],
  currentTransfer:['本次手动任务','This transfer'], reauthorize:['重新授权并同步','Sign in & sync'],
  waitLogin:['等待浏览器授权','Waiting for browser sign-in'], historyTransfers:['历史任务','Transfer history'],
  operationNew:['新建笔记','New note'], operationUpdate:['更新笔记','Updated note'], operationCopy:['保留原文并另存','Saved a separate copy'],
};
// ICU Hans-Hant mappings for interface copy. Record titles and note bodies keep their original text.
const simplified="与业两个为书云产仅从会传体关内写击创删办务动区单历双发号后启哔围图坚处复头夸夹宝对导将属并库应开异弃归当录径态总户扩择换据数断无时显暂机权条来标档检没浏点状独现盘确笔筛签类红纪线组细织结给继续绿编缩网联腾节范获蓝补观览认议讯记访识试话询该语说请读调谱败账贴资转轮载辑达过运这进连适选邮钉钟链错闭问间阅队随静页项须预领题额飞鸢脉颗场荐见";
const traditional="與業兩個為書雲產僅從會傳體關內寫擊創刪辦務動區單歷雙發號後啓嗶圍圖堅處復頭誇夾寶對導將屬並庫應開異棄歸當錄徑態總戶擴擇換據數斷無時顯暫機權條來標檔檢沒瀏點狀獨現盤確筆篩簽類紅紀線組細織結給繼續綠編縮網聯騰節範獲藍補觀覽認議訊記訪識試話詢該語說請讀調譜敗賬貼資轉輪載輯達過運這進連適選郵釘鐘鏈錯閉問間閱隊隨靜頁項須預領題額飛鳶脈顆場薦見";
const characters=new Map(Array.from(simplified,(ch,i)=>[ch,traditional[i]]));
const phrases={'接口':'介面','账号':'帳號','登录':'登入','退出':'結束','软件':'軟體','菜单':'選單','后台':'背景','网盘':'雲端硬碟','文件夹':'資料夾','源代码':'原始碼','机器人':'機器人','保存':'儲存','设置':'設定','网络':'網路','沿着':'沿著','聊天记录':'聊天記錄','源文件':'來源檔案','读取':'讀取','开发':'開發'};
const phrasePattern=new RegExp(Object.keys(phrases).join('|'),'g');
const traditionalUI=value=>String(value).replace(phrasePattern,m=>phrases[m]).replace(/[\u3400-\u9fff]/g,ch=>characters.get(ch)||ch);
const desktopLanguage=window.cosmoDesktop && new URLSearchParams(location.search).get('desktopLanguage');
const storedLanguage=localStorage.getItem('archive-language') || desktopLanguage;
const systemLanguage = navigator.language || 'en';
const defaultLanguage = /^zh-(TW|HK|MO|Hant)/i.test(systemLanguage) ? 'zh-Hant' : /^zh/i.test(systemLanguage) ? 'zh' : 'en';
export let language=['zh','zh-Hant','en'].includes(storedLanguage)?storedLanguage:defaultLanguage;
export const locale=()=>language==='en'?'en-GB':language==='zh-Hant'?'zh-Hant':'zh-CN';
export function setLanguage(value) {
  if(!['zh','zh-Hant','en'].includes(value)) return;
  language=value;
  localStorage.setItem('archive-language',value);
}
export const pick=(zh,en)=>language==='en'?en:language==='zh-Hant'?traditionalUI(zh):zh;
export const t=key=>labels[key]?pick(...labels[key]):key;
const dateFormats = new Map();
export const format = (stamp, options = {}) => {
  if (!stamp) return '—';
  const key = locale() + JSON.stringify(options);
  if (!dateFormats.has(key)) dateFormats.set(key, new Intl.DateTimeFormat(locale(), options));
  return dateFormats.get(key).format(typeof stamp === 'string' ? new Date(stamp) : new Date(stamp * 1000));
};
export const shortTime = stamp => format(stamp, {hour:'2-digit',minute:'2-digit',hour12:false});
export const longTime = stamp => format(stamp, {year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
export function translate(root = document) {
  root.querySelectorAll('[data-i]').forEach(el => el.textContent = t(el.dataset.i));
  root.querySelectorAll('[data-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.placeholder);
    el.setAttribute('aria-label', el.placeholder);
  });
  root.querySelectorAll('[data-aria]').forEach(el => el.setAttribute('aria-label',t(el.dataset.aria)));
}
