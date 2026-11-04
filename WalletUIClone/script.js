document.addEventListener('DOMContentLoaded', () => {
  const state = { assets: [], debts: [], savings: [], categories: [], categoryTaxonomy: [], profiles: [], session: null, currentProfileId: null, editingProfileId: null, debtReport: null, reportView: 'cashflow', reportCache: {}, txns: [], monthTxns: [], previousTxns: [], previousNetWorth: null, cashflow: [], chartMonths: 6, type: 'expense', prefillAccountId: null, editingTransactionId: null, editingJournalId: null, editingTransactionTags: [], editingSavingId: null, savingView: 'active', settlingSavingId: null, settleCalc: null, settingsSection: 'categories', pnlAccountId: null, health: null, healthCharts: {}, walletView: 'active', editingAccountId: null, editingMarkers: '', investDetailId: null, focusTxnId: null, focusTimer: null, invest: null, investModal: null, tradeContext: null, cashContext: null, budgetReport: null, budgetOptions: null, editingBudgetId: null, bills: [], billSummary: null, editingBillId: null, billOptions: null, searchResults: null, searchMeta: null, searchTimer: null, accountPage: 1, accountPageSize: 10, txnPage: 1, txnPageSize: 10, booted: false, fullLoaded: false, loadedAt: {dashboard:0,wallet:0,transactions:0,reports:0,bills:0,health:0,invest:0,settings:0} };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const money = v => `${Math.round(Number(v || 0)).toLocaleString('vi-VN')} đ`;
  // Trục tiền của biểu đồ cột thu/chi: nhãn "M" làm tròn gọn, và khi chưa có dữ liệu vẫn có thang 0–1M thay vì thang vô nghĩa
  const axisMillions=v=>Number(v)===0?'0':`${(Number(v)/1e6).toLocaleString('vi-VN',{maximumFractionDigits:2})}M`;
  const moneyAxis=values=>({beginAtZero:true,suggestedMax:values.some(v=>Number(v)>0)?undefined:1e6,ticks:{callback:axisMillions,maxTicksLimit:7}});
  const currentMonth = () => isoDate().slice(0,7);
  const formatDay = value => value ? new Date(`${value}T00:00:00`).toLocaleDateString('vi-VN') : '—';
  const INTERNAL_TAG_PREFIXES = ['wallet-ui:','finwealth-subcategory:','finwealth-scope:','finwealth-property:','finwealth-source:'];
  // Nguồn ghi: hóa đơn định kỳ tự ghi (nhận từ dấu trong ghi chú), nhập tay trên giao diện, hoặc nhập qua Claude (tag finwealth-source:ai). Giao dịch cũ chưa có dấu thì không hiện icon.
  const ORIGINS = {bill:{icon:'repeat',label:'Ghi tự động từ hóa đơn định kỳ'},manual:{icon:'keyboard',label:'Nhập tay trên Wallet UI'},ai:{icon:'sparkles',label:'Nhập qua Claude theo yêu cầu'}};
  const originFromTags = tags => { const tag=(tags||[]).map(String).find(item=>item.startsWith('finwealth-source:')); const value=tag?tag.slice('finwealth-source:'.length):''; return ORIGINS[value]?value:''; };
  const transactionOrigin = transaction => originFromTags(transaction.tags) || (/\[FINWEALTH_BILL_RUN\]/.test(transaction.notes||'')?'bill':'');
  const originBadge = transaction => { const origin=transactionOrigin(transaction); return origin?`<span class="txn-origin origin-${origin}" title="${ORIGINS[origin].label}"><i data-lucide="${ORIGINS[origin].icon}"></i></span>`:''; };
  const userTags = tags => (tags||[]).map(String).filter(tag => !INTERNAL_TAG_PREFIXES.some(prefix => tag.startsWith(prefix)));
  // ===== Chú giải (dấu "i") cho nhóm nợ và công thức các báo cáo. Nội dung được dựng lúc hiện để luôn dùng đúng tham số đang áp dụng (số tháng, tỷ lệ, mốc). =====
  const tipContext=()=>{const health=state.health,policy=state.debtReport?.lending?.policy||{};return {window:health?.runway.window||6,min:health?.runway.min||3,target:health?.runway.target||6,rateTarget:health?.flow.target||20,exempt:(health?.flow.exemptLabels||['Đầu tư','Khấu hao','Bảo hiểm']).join(', '),warn:health?.debt.warn||30,danger:health?.debt.danger||40,l2:policy.level2Months||6,l3:policy.level3Months||12,rates:{1:0,2:0,3:1,...(policy.rates||{})},ins:state.insurance?.settings||{}}};
  const tipPct=value=>`${Math.round(Number(value||0)*100)}%`;
  const TIPS={
    'card.statement':()=>'Kỳ sao kê chốt vào ngày bạn khai báo hằng tháng; hạn trả là ngày đến hạn đầu tiên sau ngày chốt.\nDư nợ sao kê = dư nợ thẻ cuối ngày chốt (tính ngược từ số dư hiện tại), hoặc số bạn nhập từ sao kê ngân hàng.\nCòn phải trả = dư nợ sao kê − tiền chuyển vào thẻ từ sau ngày chốt. Chi tiêu mới sau ngày chốt thuộc kỳ sau nên chưa phải trả.',
    'card.fee':()=>'Phí thu mỗi năm vào ngày bạn khai báo. Nếu thẻ miễn phí khi chi đủ mức, thanh tiến độ cho thấy chi tiêu từ lần thu phí gần nhất tới hôm nay so với mức yêu cầu.\nLịch sử nhận diện theo diễn giải (“Phí thường niên”, “Hoàn phí…”) hoặc theo khoản ghi bằng nút “Ghi phí / lãi phạt”.',
    'card.reward':()=>'Ước tính từ các khoản chi từ thẻ trong từng kỳ sao kê, theo quy tắc bạn khai báo: quy tắc theo hạng mục được xét trước, quy tắc không gắn hạng mục áp dụng cho phần còn lại; hạng mục “không được hoàn” bị loại; mỗi quy tắc bị chặn ở mức tối đa mỗi kỳ; kỳ chi chưa đủ mức tối thiểu thì không có ưu đãi.\nĐây là số ước tính, số thực nhận do ngân hàng tính.',
    'card.points':()=>'Số điểm = số điểm ngân hàng báo ở lần bạn cập nhật gần nhất + điểm ước tính của các kỳ đã chốt sau đó (kỳ đang mở chưa tính). Điểm đã đổi hoặc hết hạn chỉ biết khi cập nhật lại.',
    'card.net':()=>'Chênh lệch thực tế = hoàn tiền đã ghi sổ + hoàn phí − (phí thường niên + lãi/phí phạt + phí khác) trong 365 ngày gần nhất. Dương nghĩa là thẻ đang có lợi hơn chi phí của nó.',
    'tile.runway':c=>`Tài sản nhóm 1 ÷ chi phí sinh hoạt trung bình ${c.window} tháng đã qua.\nNhóm 1 = tài khoản thanh khoản (đã trừ dư nợ thẻ tín dụng) + sổ tiết kiệm; ví đang âm không tính.\nTốt: từ ${c.target} tháng · Chú ý: từ ${c.min} tháng · dưới đó: Cần cải thiện.`,
    'tile.savings':c=>`(Thu − Chi + chi thuộc nhóm ${c.exempt}) ÷ Thu, gộp ${c.window} tháng đã qua.\nBỏ giao dịch vay/nợ và bút toán dự phòng; tháng không có thu nhập không tính.\nTốt: từ ${c.rateTarget}% · Chú ý: từ 0% · dưới 0%: Cần cải thiện.`,
    'tile.cashflow':()=>'Thu − Chi trong tháng hiện tại (bỏ vay/nợ và bút toán dự phòng). Tháng chưa kết thúc nên số còn thay đổi.\nTốt khi không âm, Chú ý khi âm.',
    'tile.living':c=>`Chi thuộc nhóm “Chi phí sinh hoạt” trong tháng này (phân nhóm hạng mục ở Cài đặt).\nSo với mức trung bình ${c.window} tháng trước, quy theo số ngày đã qua của tháng: Tốt khi không quá 105%, Chú ý đến 120%, trên đó là Cần cải thiện.`,
    'tile.networth':()=>'Tổng số dư các tài khoản đang hoạt động: tiền, tiết kiệm, đầu tư, tài sản khác và cho vay (đã trừ dự phòng khó đòi) − nợ vay − dư nợ thẻ tín dụng.\nTốt khi không thấp hơn cuối tháng cách đây 12 tháng.',
    'tile.debt':c=>`Dư nợ vay + dư nợ thẻ tín dụng theo số dư hiện tại.\nĐánh giá theo Trả nợ ÷ thu nhập tháng (trung bình ${c.window} tháng): Tốt dưới ${c.warn}%, Chú ý từ ${c.warn}%, Cần cải thiện từ ${c.danger}%.`,
    'tile.invest':()=>'Vàng và ngoại tệ định giá theo giá thị trường (cập nhật tối đa 1 lần/ngày); chứng khoán, bất động sản theo số dư sổ sách.\nLãi/lỗ chưa chốt = giá trị hiện tại − giá vốn bình quân của vàng và ngoại tệ.',
    'ins.planned':()=>'Tổng phí các kỳ bắt buộc hoặc tái tục đến hạn trong 12 tháng tới mà chưa có giao dịch đóng phí được gán (kể cả kỳ đang trong ân hạn).\nHợp đồng đã sang giai đoạn đóng linh hoạt, đã kết thúc hoặc không có kỳ cố định thì không tính.',
    'ins.last12':()=>'Tổng phí và khoản đóng thêm đã gán vào hợp đồng trong 365 ngày qua. Bản sao ở hồ sơ kia (loại “không tính”) bị bỏ để không tính đôi.',
    'ins.value':()=>'Giá trị tài khoản hợp đồng theo bản sao kê gần nhất của công ty bảo hiểm (chỉ cộng hợp đồng đang hiệu lực).\nChỉ để theo dõi: bạn không có kế hoạch rút nên số này không được tính vào tài sản ròng.',
    'ins.paid':()=>'Tổng phí và khoản đóng thêm đã gán vào hợp đồng (không gồm bản sao ở hồ sơ kia và các khoản “chi phí công ty đã trừ”).\nKhoản nộp từ ngày sao kê trở đi chưa nằm trong số dư nên không tính vào chi phí đã bị trừ.',
    'ins.fees':()=>'Chi phí công ty đã trừ = tiền đã đóng (trước ngày sao kê) − tiền đã rút − số dư hiện tại. Gồm phí ban đầu, phí bảo hiểm rủi ro, phí quản lý hợp đồng, phí quỹ và phí các sản phẩm bán kèm; đã cộng trừ cả lãi đầu tư nên là số ròng.\nChi phí/năm = chi phí ÷ số năm từ ngày hiệu lực đến ngày sao kê.',
    'ins.recon':()=>'So khớp số tiền đã đóng với cách ghi sổ trong Firefly: phần đã ghi chi phí (phí gán vào hợp đồng bằng giao dịch chi, cộng các khoản ghi chi phí từ tài khoản “bảo hiểm”) và phần còn nằm trong tài khoản “bảo hiểm”. Hai phần cộng lại phải bằng số đã đóng; dư ra nghĩa là một khoản đang bị tính hai lần.',
    'ins.booked':()=>'Giá vốn ghi sổ = số dư đầu kỳ + giao dịch đã gán chuyển vào tài khoản Firefly của hợp đồng − giao dịch đã gán chuyển ra khỏi tài khoản đó.\nPhí chi thẳng từ ngân hàng, không qua tài khoản bảo hiểm, không làm tăng giá vốn.',
    'ins.cover':c=>`Dự báo bằng cách trừ dần khấu trừ hàng tháng khỏi giá trị tài khoản theo sao kê mới nhất: chi phí bảo hiểm rủi ro theo tuổi (bảng minh họa, hiệu chỉnh theo “khấu trừ trong năm” nếu sao kê có) + phí quản lý, rồi cộng lãi giả định mỗi tháng.\nHết giá trị thì hợp đồng mất hiệu lực sau thời gian ân hạn.\nĐỏ khi dưới ${c.ins.coverDangerYears??1} năm, vàng khi dưới ${c.ins.coverWarnYears??3} năm. Chỉ là ước tính, không phải cam kết của công ty bảo hiểm.`,
    'ins.attention':c=>`Nhắc kỳ phí sắp đến hạn (từ ${c.ins.reminderDays?.[0]??30} ngày trước), kỳ đang trong ân hạn, kỳ bắt buộc chưa gán giao dịch, sao kê quá ${c.ins.staleMonths??13} tháng và dự báo sắp hết giá trị tài khoản.`,
    'ins.phase':()=>'Hợp đồng liên kết thường bắt buộc đóng phí vài năm đầu, sau đó đóng linh hoạt: còn giá trị tài khoản là còn bảo vệ.\nGiai đoạn bắt buộc: app nhắc từng kỳ. Giai đoạn linh hoạt: chỉ cảnh báo theo thời gian còn bảo vệ.',
    'ins.coverage':()=>'Cộng các quyền lợi chính (dấu ★) của những hợp đồng đang hiệu lực, theo từng người và từng nhóm. Quyền lợi của trẻ dưới 4 tuổi bảo hiểm đã nhân hệ số chi trả hiện tại.\nĐây là mức tối thiểu theo hợp đồng (số tiền bảo hiểm), chưa cộng giá trị tài khoản và không gồm quyền lợi đang trong thời gian chờ.',
    'ins.benefits':()=>'Mỗi dòng là một quyền lợi trong hợp đồng: số tiền, cách tính, điều kiện, thời gian chờ và giới hạn số lần.\n“Đã dùng” để theo dõi quyền lợi chỉ chi trả một vài lần (ví dụ tối đa 2 bệnh hiểm nghèo). Thời gian chờ tính từ ngày hiệu lực hợp đồng. Số tiền chỉ để theo dõi, quyết định chi trả thuộc công ty bảo hiểm theo điều khoản hợp đồng.',
    'ins.reconcile':()=>'Số dư tài khoản trong Firefly so với tổng giá vốn ghi sổ của các hợp đồng dùng tài khoản đó. Lệch nghĩa là còn giao dịch chưa gán hoặc số dư đầu kỳ chưa khai.',
    'tile.budget':()=>'Đã chi ÷ tổng hạn mức các ngân sách của tháng này.\nCần cải thiện khi vượt 100%; Chú ý khi cao hơn tiến độ ngày của tháng quá 10 điểm %.',
    'flow.income':()=>'Tổng số tiền thu trong kỳ đang lọc, bỏ giao dịch vay/nợ và bút toán dự phòng.',
    'flow.expense':()=>'Tổng số tiền chi trong kỳ đang lọc, bỏ giao dịch vay/nợ và bút toán dự phòng.',
    'flow.net':()=>'Tổng thu − Tổng chi trong kỳ đang lọc.',
    'flow.rate':c=>`(Thu − Chi + chi thuộc nhóm ${c.exempt}) ÷ Thu của kỳ đang lọc. Mốc tốt: từ ${c.rateTarget}%.\nChi vào các nhóm đó là chuyển tiền sang tài sản hoặc chi phí không bằng tiền nên không bị trừ.`,
    'flow.chart':()=>'Thu và chi từng tháng trong 12 tháng gần nhất, không phụ thuộc bộ lọc thời gian.',
    'flow.rateChart':c=>`Mỗi cột = (Thu − Chi + chi nhóm ${c.exempt}) ÷ Thu của tháng, cắt ở ±100%. Cột xanh đạt mốc ${c.rateTarget}%.`,
    'flow.table':()=>'Chi sinh hoạt = chi thuộc nhóm “Chi phí sinh hoạt”.\nDòng tiền ròng = Thu − Chi. Tỷ lệ tiết kiệm tính như công thức ở thẻ Tỷ lệ tiết kiệm.',
    'expense.groups':c=>`Mỗi hạng mục chi thuộc đúng một nhóm (đổi ở Cài đặt). Chỉ nhóm “Chi phí sinh hoạt” được tính là chi phí sinh hoạt.\nChi thuộc nhóm ${c.exempt} không bị trừ khi tính tỷ lệ tiết kiệm.`,
    'runway.living':c=>`Chi phí sinh hoạt TB = tổng chi nhóm “Chi phí sinh hoạt” trong ${c.window} tháng đã qua (không tính tháng hiện tại) ÷ ${c.window}.`,
    'runway.tier1':()=>'Nhóm 1 = tài khoản thanh khoản (tiền mặt, ngân hàng, ví, quỹ riêng; đã trừ dư nợ thẻ tín dụng) + sổ tiết kiệm.\nSố tháng = Nhóm 1 ÷ chi phí sinh hoạt TB. Ví đang âm không tính.',
    'runway.tier2':()=>'Nhóm 2 = Nhóm 1 + tài khoản đầu tư: vàng, ngoại tệ theo giá thị trường; chứng khoán, bất động sản theo số dư.',
    'runway.tier3':()=>'Nhóm 3 = Nhóm 2 + tài sản khác (bảo hiểm, xe…) + cho vay (đã trừ dự phòng khó đòi) − nợ vay.\nĐây là toàn bộ tài sản ròng quy ra số tháng chi tiêu.',
    'runway.chart':c=>`Điểm đặc: số liệu máy chủ đã chụp đúng ngày. Điểm rỗng: ước tính suy ngược từ giao dịch.\nMỗi điểm = tài sản lúc đó ÷ chi sinh hoạt TB ${c.window} tháng kết thúc ở tháng đó.`,
    'net.chart':()=>'Tài sản ròng cuối mỗi tháng, suy ngược từ số dư hiện tại bằng cách hoàn tác các giao dịch sau mốc đó.',
    'net.composition':()=>'Theo số dư sổ sách trong Firefly. Cho vay hiển thị thuần: đã trừ dự phòng phải thu khó đòi. Ví đang âm không tính là nợ.',
    'debt.total':()=>'Dư nợ vay + dư nợ thẻ tín dụng theo số dư hiện tại.',
    'debt.toAssets':()=>'Tổng nợ phải trả ÷ tổng tài sản (cho vay đã trừ dự phòng khó đòi).',
    'debt.toIncome':()=>'Tổng nợ phải trả ÷ tổng thu nhập 12 tháng đã qua (bỏ vay/nợ).',
    'debt.service':c=>`Trả nợ trung bình mỗi tháng ÷ thu nhập trung bình mỗi tháng, trong ${c.window} tháng đã qua. Trả nợ = chi hạng mục “Trả nợ”.\nNên dưới ${c.warn}%; từ ${c.danger}% là nguy hiểm.`,
    'debt.groups':c=>`Phân nhóm cho vay theo tuổi nợ, tính cho từng lần cho vay (không theo cả khách nợ). Thu nợ được trừ vào lần cho vay cũ nhất trước (FIFO).\n• Nhóm 1 · Thu hồi được: chưa quá ${c.l2} tháng, dự phòng ${tipPct(c.rates[1])}\n• Nhóm 2 · Khó thu hồi: quá ${c.l2} đến ${c.l3} tháng, dự phòng ${tipPct(c.rates[2])}\n• Nhóm 3 · Rất khó thu hồi: quá ${c.l3} tháng, dự phòng ${tipPct(c.rates[3])}\n• Nhóm 5 · Không thể thu hồi: chỉ do bạn chọn thủ công cho cả khách nợ, dự phòng ${tipPct(c.rates[5])}`,
    'debt.group1':c=>`Nhóm 1 · Thu hồi được: lần cho vay chưa quá ${c.l2} tháng. Dự phòng ${tipPct(c.rates[1])}.`,
    'debt.group2':c=>`Nhóm 2 · Khó thu hồi: lần cho vay quá ${c.l2} tháng nhưng chưa quá ${c.l3} tháng. Dự phòng ${tipPct(c.rates[2])}.`,
    'debt.group5':c=>`Nhóm 5 · Không thể thu hồi: bạn chọn thủ công cho một khách nợ (không tự suy ra từ tuổi nợ). Dự phòng ${tipPct(c.rates[5])}: giá trị khoản này trừ hết khỏi tài sản; khoản nợ vẫn còn trong sổ và nếu sau này thu được thì hoàn nhập dự phòng. Khách nợ nhóm 5 hiện ở mục riêng "Không thể thu hồi" bên dưới danh sách cho vay.`,
    'debt.group3':c=>`Nhóm 3 · Rất khó thu hồi: lần cho vay quá ${c.l3} tháng. Dự phòng ${tipPct(c.rates[3])}: giá trị khoản này được trừ khỏi tài sản, nhưng khoản nợ vẫn còn và vẫn đòi; thu được thì hoàn nhập dự phòng.`,
    'debt.override':()=>'Mặc định “Tự động” theo tuổi nợ. Chọn một nhóm cụ thể là ghi đè thủ công cho cả khách nợ, có hiệu lực từ hôm nay.\nDùng khi biết rõ khả năng trả (đã hẹn lịch trả, mất liên lạc…).',
    'debt.donut':()=>'Cơ cấu phải thu hiện tại theo nhóm tuổi nợ. Nhóm không còn số dư thì không hiển thị.',
    'debt.trend':()=>'Phải thu cuối mỗi tháng chia theo nhóm tuổi nợ tại ngày đó (tính lại theo quy tắc hiện hành), cùng đường dự phòng đã ghi sổ đến ngày đó.',
    'debt.waterfall':()=>'Phải thu gốc được chia thành giá trị thuần (tính vào tài sản) và dự phòng. Phần gạch chéo là dự phòng cần lập thêm nhưng chưa ghi sổ.',
    'debt.gross':()=>'Tổng số các khách nợ còn nợ bạn theo sổ, chưa trừ dự phòng. Khoản này vẫn được đòi bình thường.',
    'debt.required':c=>`Σ (số tiền còn nợ của từng lần cho vay × tỷ lệ dự phòng của nhóm).\nTỷ lệ: nhóm 1 ${tipPct(c.rates[1])}, nhóm 2 ${tipPct(c.rates[2])}, nhóm 3 ${tipPct(c.rates[3])}, nhóm 5 ${tipPct(c.rates[5])}.`,
    'debt.booked':()=>'Số dư tài khoản “Dự phòng phải thu khó đòi” trong Firefly (đã trích lập − đã hoàn nhập). Đây là ước tính tổn thất, không phải tiền để dành: không có tài khoản tiền nào bị trừ.\nApp tự cân lại cho bằng số cần lập: lần cho vay quá hạn thì trích lập thêm, thu được nợ thì hoàn nhập. Bút toán không tính vào thu/chi.',
    'debt.net':()=>'Phải thu gốc − dự phòng đã ghi sổ. Đây là số cho vay được tính vào tài sản ròng, số tháng sống được và tỷ lệ nợ/tài sản.',
    'inv.value':()=>'Vàng, ngoại tệ theo giá thị trường; chứng khoán, bất động sản theo số dư sổ sách; sổ tiết kiệm theo tiền gốc.',
    'inv.yield':()=>'Tiết kiệm: lãi suất bình quân gia quyền theo gốc các sổ.\nChứng khoán: lãi/lỗ đã hạch toán trong năm ÷ số dư bình quân năm.\nVàng, ngoại tệ: (giá trị hiện tại − giá vốn) ÷ giá vốn, chưa chốt.\nBất động sản: chưa có lợi suất đến khi hạch toán bán.',
    'budget.limit':()=>'Tổng hạn mức của các ngân sách trong tháng đang chọn.',
    'budget.spent':()=>'Tổng chi thuộc các ngân sách trong tháng đang chọn.',
    'budget.left':()=>'Tổng hạn mức − đã chi.',
    'budget.unbudgeted':()=>'Số ghi chép chi trong tháng chưa gán ngân sách nào.'
  };
  const tip=key=>`<span class="info-tip" tabindex="0" role="button" aria-label="Giải thích" data-tip-key="${key}">i</span>`;
  const attachStaticTips=()=>$$('[data-tip-for]').forEach(node=>{if(!node.querySelector('.info-tip'))node.insertAdjacentHTML('beforeend',tip(node.dataset.tipFor))});
  const tipPop=document.createElement('div');tipPop.className='tip-pop';tipPop.setAttribute('role','tooltip');tipPop.hidden=true;document.body.appendChild(tipPop);
  let tipTarget=null;
  function hideTip(){tipTarget=null;tipPop.hidden=true}
  function showTip(target){
    const render=TIPS[target.dataset.tipKey];if(!render)return;
    tipTarget=target;tipPop.textContent=render(tipContext());tipPop.hidden=false;
    const rect=target.getBoundingClientRect(),margin=10,width=tipPop.offsetWidth,height=tipPop.offsetHeight;
    let top=rect.bottom+8;if(top+height>window.innerHeight-margin)top=Math.max(margin,rect.top-height-8);
    tipPop.style.left=`${Math.min(Math.max(margin,rect.left+rect.width/2-width/2),window.innerWidth-width-margin)}px`;tipPop.style.top=`${top}px`;
  }
  document.addEventListener('mouseover',event=>{const target=event.target.closest?.('.info-tip');if(target)showTip(target)});
  document.addEventListener('mouseout',event=>{const target=event.target.closest?.('.info-tip');if(target&&!target.contains(event.relatedTarget))hideTip()});
  document.addEventListener('focusin',event=>{const target=event.target.closest?.('.info-tip');if(target)showTip(target)});
  document.addEventListener('focusout',event=>{if(event.target.closest?.('.info-tip'))hideTip()});
  // Bắt ở pha capture để bấm vào dấu "i" trong một thẻ bấm được (vd. thẻ chỉ số) không kích hoạt thẻ đó; trên điện thoại bấm để mở/đóng.
  document.addEventListener('click',event=>{const target=event.target.closest?.('.info-tip');if(!target){hideTip();return}event.preventDefault();event.stopPropagation();tipTarget===target?hideTip():showTip(target)},true);
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideTip();const target=event.target.closest?.('.info-tip');if(target&&(event.key==='Enter'||event.key===' ')){event.preventDefault();tipTarget===target?hideTip():showTip(target)}});
  window.addEventListener('scroll',hideTip,true);
  const padDatePart=value=>String(value).padStart(2,'0');
  // Ngày theo giờ máy (VN); toISOString() là UTC nên trước 7h sáng sẽ bị lùi một ngày.
  const isoDate=(date=new Date())=>`${date.getFullYear()}-${padDatePart(date.getMonth()+1)}-${padDatePart(date.getDate())}`;
  function formatVietnamDateTime(value){const date=value instanceof Date?value:new Date(value);if(Number.isNaN(date.getTime()))return '';return `${padDatePart(date.getDate())}/${padDatePart(date.getMonth()+1)}/${date.getFullYear()} ${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}`}
  function formatDateTimeLocal(date){return `${date.getFullYear()}-${padDatePart(date.getMonth()+1)}-${padDatePart(date.getDate())}T${padDatePart(date.getHours())}:${padDatePart(date.getMinutes())}`}
  function parseVietnamDateTime(value){const match=String(value||'').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/);if(!match)return null;const [,day,month,year,hour,minute]=match.map(Number),date=new Date(year,month-1,day,hour,minute);if(date.getFullYear()!==year||date.getMonth()!==month-1||date.getDate()!==day||date.getHours()!==hour||date.getMinutes()!==minute)return null;return {iso:`${year}-${padDatePart(month)}-${padDatePart(day)}T${padDatePart(hour)}:${padDatePart(minute)}`,display:`${padDatePart(day)}/${padDatePart(month)}/${year} ${padDatePart(hour)}:${padDatePart(minute)}`}}
  const configs = {
    expense: { source:'asset', destination:'fixed', destinationName:'chi tiêu khác', sl:'Tài khoản chi', hint:'Tài khoản đích cố định: chi tiêu khác' },
    income: { source:'fixed', sourceName:'Thu nhập khác', destination:'asset', dl:'Tài khoản nhận', hint:'Tài khoản nguồn cố định: Thu nhập khác' },
    transfer: { source:'asset', destination:'asset', sl:'Tài khoản nguồn', dl:'Tài khoản đích' },
    lend: { source:'asset', destination:'debt', sl:'Tài khoản cho vay', dl:'Tài khoản nợ phải thu' },
    borrow: { source:'debt', destination:'asset', sl:'Khoản đi vay', dl:'Tài khoản nhận tiền' },
    collect: { source:'debt', destination:'asset', sl:'Khoản nợ cần thu', dl:'Tài khoản nhận tiền' },
    repay: { source:'asset', destination:'debt', sl:'Tài khoản trả tiền', dl:'Khoản nợ cần trả' }
  };

  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, { ...options, headers:{'Content-Type':'application/json', ...(options.headers || {})} });
    const body = await response.json().catch(() => ({}));
    if (response.status === 401 && body.code === 'unauthenticated') { location.reload(); throw new Error('Phiên đăng nhập đã hết hạn.'); }
    if (!response.ok) throw new Error(body.message || body.error || `Firefly HTTP ${response.status}`);
    return body;
  }
  function invalidateLoaded(){state.fullLoaded=false;for(const key of Object.keys(state.loadedAt))state.loadedAt[key]=0;state.reportCache={}}
  function toast(message, error = false) {
    let node = $('#apiToast');
    if (!node) { node = document.createElement('div'); node.id = 'apiToast'; document.body.appendChild(node); }
    node.className = `api-toast ${error ? 'error' : 'success'} show`; node.textContent = message;
    clearTimeout(node.timer); node.timer = setTimeout(() => node.classList.remove('show'), 3500);
  }
  const profileInitials=name=>String(name||'FF').trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()||'').join('');
  function renderProfiles(){const current=state.profiles.find(item=>item.id===state.currentProfileId)||state.profiles[0],name=current?.name||'Firefly';$('#currentProfileName').textContent=name;document.body.classList.toggle('group-readonly',Boolean(current?.group||current?.shared));document.body.classList.toggle('not-owner',Boolean(state.session&&!state.session.owner));document.body.classList.toggle('profile-common',Boolean(current?.common));document.body.classList.toggle('profile-fund',Boolean(current?.fund));$('#openFund').hidden=!current||current.group||!state.profiles.some(item=>!item.group&&(current.fund?item.id===current.fundOwner:item.fund&&item.fundOwner===current.id));const capitalView=Boolean(current?.common||(current?.group&&current.hasCommon));document.body.classList.toggle('capital-report',capitalView);$$('#reportViewSelect option').forEach(option=>{if(option.value==='capital')option.hidden=!capitalView});$('#currentProfileInitials').textContent=profileInitials(name);$('#profileList').innerHTML=state.profiles.map(item=>`<div class="profile-item-row"><button class="profile-item ${item.id===state.currentProfileId?'active':''}" data-select-profile="${item.id}"><span class="profile-item-avatar">${esc(profileInitials(item.name))}</span><span class="profile-item-name">${esc(item.name)}</span>${item.group?'<span class="profile-group-tag" title="Gộp dữ liệu các hồ sơ thành viên, chỉ để xem">Tổng hợp</span>':''}${item.shared?'<span class="profile-group-tag" title="Hồ sơ của thành viên khác trong nhóm, chỉ để xem">Chỉ xem</span>':''}${item.id===state.currentProfileId?'<i data-lucide="check"></i>':''}</button>${state.session?.owner&&!item.group?`<button class="profile-edit-btn" data-edit-profile="${item.id}" title="Chỉnh sửa kết nối"><i data-lucide="pencil"></i></button>`:''}</div>`).join('')||'<div class="profile-loading">Chưa có kết nối.</div>';$('#openAddProfile').hidden=!state.session?.owner;$('#sessionEmail').textContent=state.session?.email||'';lucide.createIcons()}
  // Một lần tải hồ sơ dùng chung cho mọi nơi gọi: các màn hình mở thẳng từ địa chỉ (#reports-budget) cần biết hồ sơ đang xem có phải nhóm hay không trước khi chọn API.
  let profilesInflight=null;
  function loadProfiles(){if(!profilesInflight)profilesInflight=loadProfilesNow().finally(()=>{profilesInflight=null});return profilesInflight}
  async function loadProfilesNow(){try{const [result,me]=await Promise.all([api('/profiles'),api('/auth/me')]);state.session=me.data;state.profiles=result.data.profiles;state.currentProfileId=result.data.currentId;renderProfiles()}catch(error){toast(`Không tải được hồ sơ kết nối: ${error.message}`,true)}}
  async function switchProfile(id){if(!id||id===state.currentProfileId)return $('#profileMenu').classList.remove('open');try{await api('/profiles/select',{method:'POST',body:JSON.stringify({id})});location.reload()}catch(error){toast(error.message,true)}}
  function options(select, accounts) {
    select.innerHTML = '<option value="">Chọn tài khoản</option>' + accounts.map(a => `<option value="${a.id}">${esc(a.name)} (${money(a.balance)})</option>`).join('');
  }
  function renderTransactionAccountOptions(){const select=$('#txnAccountFilter'),current=select.value;select.innerHTML='<option value="">Tất cả</option><optgroup label="Tài khoản tài sản">'+state.assets.map(a=>`<option value="${a.id}">${esc(a.name)}${a.active?'':' (đã ẩn)'}</option>`).join('')+'</optgroup><optgroup label="Tài khoản nợ">'+state.debts.map(a=>`<option value="${a.id}">${esc(a.name)}${a.active?'':' (đã ẩn)'}</option>`).join('')+'</optgroup>';if([...select.options].some(option=>option.value===current))select.value=current}
  const categoryIcon=name=>{const meta=categoryIconMeta(name);return `<span class="cat-icon tone-${meta.tone}">${iconTag(meta)}</span>`};
  const CATEGORY_ICON_RULES=[
    [/cà phê|cafe|coffee/,'coffee','food'],
    [/đi chợ|siêu thị|thực phẩm|grocery/,'shopping-basket','food'],
    [/nước uống|đồ uống|bia|rượu/,'cup-soda','food'],
    [/ăn |ăn$|ăn tiệm|ăn tối|ăn uống|nhà hàng|quán|nhậu|food/,'utensils-crossed','food'],
    [/bảo hiểm xe/,'shield-check','transport'],
    [/xăng|dầu xe|fuel/,'fuel','transport'],
    [/taxi|grab|thuê xe|xe ôm/,'car','transport'],
    [/gửi xe|đỗ xe|parking/,'square-parking','transport'],
    [/sửa chữa.*xe|bảo dưỡng|rửa xe/,'wrench','transport'],
    [/máy bay|vé máy bay/,'plane','fun'],
    [/tàu|vé xe|đường bộ|cầu đường/,'train-front','transport'],
    [/đi lại|xe|giao thông|transport/,'car','transport'],
    [/internet|wifi|mạng/,'wifi','utility'],
    [/điện thoại|mobile|sim/,'smartphone','utility'],
    [/truyền hình|netflix|tivi/,'tv','utility'],
    [/giặt|ủi|giặc/,'washing-machine','utility'],
    [/điện/,'zap','utility'],
    [/nước|water/,'droplets','utility'],
    [/dịch vụ sinh hoạt|sinh hoạt|chung cư/,'zap','utility'],
    [/thuê nhà|tiền nhà|mua nhà|nhà cửa|sửa chữa nhà/,'house','home'],
    [/đồ đạc|đồ dùng|nội thất|sửa chửa/,'hammer','home'],
    [/khám|bệnh|bác sĩ|y tế|hospital/,'stethoscope','health'],
    [/thuốc|pharma/,'pill','health'],
    [/thể thao|gym|sport/,'dumbbell','health'],
    [/spa|massage|làm đẹp|mỹ phẩm/,'sparkles','health'],
    [/hớt tóc|cắt tóc/,'scissors','health'],
    [/sức khỏe|health/,'heart-pulse','health'],
    [/học phí|học hành|giáo dục|trường|khuyến học/,'graduation-cap','edu'],
    [/sách|book/,'book-open','edu'],
    [/sữa|milk/,'milk','family'],
    [/đồ chơi|toy/,'blocks','family'],
    [/con cái|baby|trẻ em/,'baby','family'],
    [/thú cưng|pet|chó|mèo/,'paw-print','family'],
    [/quần áo|trang phục|thời trang/,'shirt','style'],
    [/giày|giầy|dép/,'footprints','style'],
    [/phụ kiện|đồng hồ|trang sức/,'watch','style'],
    [/mua sắm|shopping/,'shopping-bag','style'],
    [/du lịch|travel|tour/,'plane','fun'],
    [/phim|ca nhạc|music|nhạc/,'film','fun'],
    [/vui chơi|giải trí|game|hưởng thụ/,'gamepad-2','fun'],
    [/cưới|wedding/,'heart','social'],
    [/ma chay|tang lễ|thờ cúng|cúng/,'church','social'],
    [/biếu|tặng|quà|gift/,'gift','social'],
    [/thăm hỏi|hiếu hỉ|big family/,'heart-handshake','social'],
    [/giao lưu|quan hệ|bạn bè/,'users','social'],
    [/từ thiện|tư thiện|pay it forward|thiện nguyện/,'hand-heart','social'],
    [/tình yêu|tình phí|người yêu/,'heart','family'],
    [/thu nợ/,'hand-coins','income'],
    [/lương|salary/,'banknote','income'],
    [/thưởng|bonus/,'award','income'],
    [/hoàn tiền|refund|được cho|được tặng/,'undo-2','income'],
    [/lãi|tiết kiệm|quỹ/,'piggy-bank','income'],
    [/thu nhập|income/,'banknote','income'],
    [/thua lỗ|mất tiền|lỗ$/,'trending-down','debt'],
    [/đầu tư|chứng khoán|cổ phiếu|forex|phái sinh|trái phiếu|start ?up/,'trending-up','invest'],
    [/vàng|ngoại tệ|gold/,'coins','invest'],
    [/cho vay/,'hand-coins','debt'],
    [/đi vay/,'arrow-down-to-line','debt'],
    [/trả nợ|nợ xấu|nợ/,'arrow-up-from-line','debt'],
    [/thanh toán tín dụng|tín dụng|credit/,'credit-card','bank'],
    [/ngân hàng|bank/,'landmark','bank'],
    [/phạt|penalty/,'triangle-alert','debt'],
    [/thuế|tax/,'landmark','bank'],
    [/phí|fee/,'receipt-text','bank'],
    [/bảo hiểm/,'shield-check','health'],
    [/phát triển/,'sprout','edu'],
    [/tiêu vặt/,'wallet','other']
  ];
  const ACCOUNT_ICON_RULES=[
    [/thẻ tín dụng|tín dụng|credit/,'credit-card','bank'],
    [/ví |momo|moca|zalo ?pay|viettel ?pay|e-?wallet/,'smartphone','bank'],
    [/tiền mặt|^cash|cash /,'banknote','income'],
    [/đầu tư|phái sinh|trái phiếu|start ?up|chứng khoán|cổ phiếu/,'trending-up','invest'],
    [/tiết kiệm|quỹ/,'piggy-bank','income'],
    [/vàng|ngoại tệ|forex|\bvang\b|ngoai te/,'coins','invest'],
    [/ô tô|oto|xe máy|xe hơi/,'car-front','transport'],
    [/bất động sản|bat dong san|nhà đất/,'building-2','home'],
    [/bảo hiểm/,'shield-check','health'],
    [/khuyến học|học/,'graduation-cap','edu'],
    [/baby|con cái/,'baby','family'],
    [/cho mượn|cho vay|nợ/,'hand-coins','debt'],
    [/đối soát|reconcil/,'scale','other'],
    [/bank|ngân hàng|vib|vpb|vcb|vietcom|techcom|tcb|acb|bidv|agri|sacom|standar|woori|shinhan|hsbc|ocb|scb|tpbank|^tk /,'landmark','bank']
  ];
  const ACCOUNT_ICON_FALLBACK={defaultAsset:['landmark','bank'],cashWalletAsset:['wallet','income'],ccAsset:['credit-card','bank'],savingAsset:['piggy-bank','income'],liabilities:['user-round','debt'],debt:['user-round','debt'],loan:['user-round','debt'],mortgage:['house','debt']};
  const DEBT_ICON_META={lend:{icon:'hand-coins',tone:'debt'},borrow:{icon:'arrow-down-to-line',tone:'debt'},collect:{icon:'hand-coins',tone:'income'},repay:{icon:'arrow-up-from-line',tone:'debt'}};
  function iconMetaFor(rules,value,fallback){const text=String(value||'').toLowerCase();for(const [pattern,icon,tone] of rules)if(pattern.test(text))return {icon,tone};return fallback}
  function categoryIconMeta(name){return iconMetaFor(CATEGORY_ICON_RULES,name,{icon:'circle-dashed',tone:'other'})}
  function accountIconMeta(account){
    const matched=iconMetaFor(ACCOUNT_ICON_RULES,account?.name,null);
    if(matched)return matched;
    const fallback=ACCOUNT_ICON_FALLBACK[account?.typeLabel]||ACCOUNT_ICON_FALLBACK.defaultAsset;
    return {icon:fallback[0],tone:fallback[1]};
  }
  function transactionIconMeta(transaction){
    const uiType=transactionUiType(transaction);
    if(DEBT_ICON_META[uiType])return DEBT_ICON_META[uiType];
    if(transaction.type==='transfer')return {icon:'arrow-left-right',tone:'bank'};
    const path=transactionCategoryPath(transaction);
    const meta=categoryIconMeta(path.subcategory||path.category);
    if(meta.tone!=='other')return meta;
    return transaction.type==='deposit'?{icon:'banknote',tone:'income'}:meta;
  }
  const iconTag=meta=>`<i data-lucide="${meta.icon}"></i>`;
  // Tài khoản gộp từ tiểu khoản (hồ sơ tổng hợp): ghi rõ từng phần đang cộng vào số dư.
  const partsText=account=>account&&account.parts?.length>1?`<span class="acc-parts">Gồm ${account.parts.map(part=>`${esc(part.profileLabel||part.profileName)} ${money(part.balance)}`).join(' + ')}</span>`:'';
  // Hồ sơ tổng hợp (Cả nhà): mỗi tài khoản/giao dịch mang nhãn người sở hữu (Boss, Madam, Gia đình) để không lẫn thành phần.
  const memberChip=item=>item&&item.profileLabel?`<span class="member-chip" data-member="${esc(item.profileLabel)}" title="Hồ sơ ${esc(item.profileName||'')}">${esc(item.profileLabel)}</span>`:'';
  function taxonomyChildren(parent){return state.categoryTaxonomy.find(item=>item.name===parent)?.children||[]}
  let taxonomyRequest=null;
  async function ensureCategoryTaxonomy(){if(state.categoryTaxonomy.length)return;if(!taxonomyRequest)taxonomyRequest=api('/category-taxonomy').then(result=>{state.categoryTaxonomy=result.data.categories||[]});try{await taxonomyRequest}finally{taxonomyRequest=null}}
  const DEBT_UI_TYPES=['lend','borrow','collect','repay'],DEBT_UI_LABELS={lend:'Cho vay',borrow:'Đi vay',collect:'Thu nợ',repay:'Trả nợ'};
  function isDebtMovement(transaction){return transaction.capital===true||DEBT_UI_TYPES.includes(transactionUiType(transaction))||(transaction.tags||[]).includes('finwealth-provision')}
  function transactionCategoryPath(transaction){const category=transaction.category||'Khác';if(transaction.subcategory)return {category,subcategory:transaction.subcategory};if(state.categoryTaxonomy.some(parent=>parent.name===category))return {category,subcategory:''};const parent=state.categoryTaxonomy.find(item=>item.children?.some(child=>child.name===category));return parent?{category:parent.name,subcategory:category}:{category,subcategory:''}}
  function renderSubcategories(selected=''){const select=$('#txnSubcategory');if(!select)return;const children=taxonomyChildren($('#txnCategory').value);select.disabled=!children.length;select.innerHTML=children.length?'<option value="">Không chọn hạng mục con</option>'+children.map(item=>`<option value="${esc(item.name)}">${esc(item.name)}</option>`).join(''):'<option value="">Không có hạng mục con</option>';if(selected&&children.some(item=>item.name===selected))select.value=selected}
  function renderCategories(selected,selectedSubcategory=''){const select=$('#txnCategory'),chips=$('#txnCategoryChips');if(!select||!chips)return;const current=selected??select.value,type=state.type==='income'?'income':'expense',categories=state.categories.filter(item=>item.types?.includes(type)&&!item.capital),frequent=[...categories].sort((a,b)=>(b.usage?.[type]||0)-(a.usage?.[type]||0)||a.name.localeCompare(b.name,'vi')).slice(0,8);select.innerHTML=categories.length?'<option value="">Chọn hạng mục cha</option>'+categories.map(item=>`<option value="${esc(item.name)}">${esc(item.name)}</option>`).join(''):`<option value="">Chưa có hạng mục ${type==='income'?'thu':'chi'} trong Firefly</option>`;if(current&&categories.some(item=>item.name===current))select.value=current;chips.innerHTML=frequent.map(item=>`<button type="button" data-category="${esc(item.name)}" title="Đã dùng ${item.usage?.[type]||0} lần">${categoryIcon(item.name)} ${esc(item.name)}</button>`).join('');$$('[data-category]',chips).forEach(button=>button.classList.toggle('active',button.dataset.category===select.value));renderSubcategories(selectedSubcategory);lucide.createIcons()}
  let categoryRequest=null;
  async function ensureCategories(){if(state.categories.length&&state.categoryTaxonomy.length)return;if(!categoryRequest)categoryRequest=Promise.all([state.categories.length?Promise.resolve({data:state.categories}):api('/categories'),state.categoryTaxonomy.length?Promise.resolve({data:{categories:state.categoryTaxonomy}}):api('/category-taxonomy')]).then(([categories,taxonomy])=>{state.categories=categories.data;state.categoryTaxonomy=taxonomy.data.categories||[];renderCategories()});try{await categoryRequest}catch(error){toast(`Không tải được hạng mục: ${error.message}`,true)}finally{categoryRequest=null}}
  // Tài khoản vàng/chứng khoán/ngoại tệ chỉ thao tác ở tab Đầu tư (mua bán, nạp rút, hạch toán) nên không đưa vào form thu chi.
  const isInvestAccount=account=>['gold','securities','forex','realEstate'].includes(account.group);
  // Tab "Tài khoản của tôi" chỉ gồm tài khoản thanh khoản (tiền mặt, ngân hàng, ví, thẻ, quỹ có mục đích); sổ tiết kiệm, đầu tư và tài sản cố định có tab riêng.
  const isLiquidAccount=account=>['cash','card','earmarked'].includes(account.group),isOtherAsset=account=>account.group==='fixed';
  // Sửa giao dịch cũ có dùng tài khoản đầu tư thì vẫn phải chọn được đúng tài khoản đó.
  const ensureAccountOption=(select,id,name='')=>{if(!id||[...select.options].some(option=>option.value===String(id)))return;const account=[...state.assets,...state.debts].find(item=>String(item.id)===String(id));if(account)select.add(new Option(`${account.name} (${money(account.balance)})`,String(account.id)));else if(name)select.add(new Option(name,String(id)))};
  // "+ Tạo người vay mới": chỉ ở tab Cho vay (khách nợ nhận tiền) và Đi vay (chủ nợ cho mình vay); Thu nợ / Trả nợ chỉ dùng khoản nợ đã có.
  const NEW_DEBTOR={
    lend:{row:'#txnDestinationRow',select:'#txnDestinationAccount',direction:'credit',label:'Tạo người vay mới',placeholder:'Tên người vay'},
    borrow:{row:'#txnSourceRow',select:'#txnSourceAccount',direction:'debit',label:'Tạo người cho vay mới',placeholder:'Tên người cho vay'}
  };
  const debtSelect=()=>$(NEW_DEBTOR[state.type]?.select||'#txnDestinationAccount');
  // Đóng form: hiện lại ô chọn khoản nợ (form tên thay chỗ ô chọn khi đang mở).
  function resetNewDebtor(){$('#txnNewDebtorForm').hidden=true;$('#txnNewDebtorOpen').hidden=!NEW_DEBTOR[state.type];$('#txnNewDebtorName').value='';$('#txnSourceAccount').hidden=$('#txnDestinationAccount').hidden=false}
  function syncNewDebtor(type){
    const config=NEW_DEBTOR[type],open=$('#txnNewDebtorOpen'),form=$('#txnNewDebtorForm');
    resetNewDebtor();if(!config)return;
    const row=$(config.row);row.appendChild(open);row.insertBefore(form,$(config.select));
    $('#txnNewDebtorLabel').textContent=config.label;$('#txnNewDebtorName').placeholder=config.placeholder;
  }
  function openNewDebtor(){$('#txnNewDebtorOpen').hidden=true;debtSelect().hidden=true;$('#txnNewDebtorForm').hidden=false;$('#txnNewDebtorName').focus()}
  async function createDebtor(){
    const config=NEW_DEBTOR[state.type],name=$('#txnNewDebtorName').value.trim(),button=$('#txnNewDebtorSave');
    if(!config)return;if(!name){toast('Vui lòng nhập tên.',true);return $('#txnNewDebtorName').focus()}
    button.disabled=true;
    try{
      const created=(await api('/debt-accounts',{method:'POST',body:JSON.stringify({name,direction:config.direction})})).data,select=$(config.select);
      state.debts=[...state.debts.filter(item=>String(item.id)!==String(created.id)),created];
      select.add(new Option(`${created.name} (${money(created.balance)})`,String(created.id)));select.value=String(created.id);
      resetNewDebtor();invalidateLoaded();
      toast(`Đã tạo “${created.name}” trong Firefly. Nhập số tiền rồi Lưu để ghi khoản ${state.type==='lend'?'cho vay':'đi vay'} đầu tiên.`);
    }catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  function selectType(type) {
    state.type = type; const c = configs[type];
    $('#addTxnModal').dataset.txnType = type;
    $$('.m-tab').forEach(t => t.classList.toggle('active', t.dataset.mtype === type));
    $('#txnSourceAccount').closest('.form-row').hidden = c.source === 'fixed';
    $('#txnDestinationRow').hidden = c.destination === 'fixed';
    $('#txnCategoryRow').hidden = ['transfer','lend','borrow','collect','repay'].includes(type);
    $('#txnBigRow').hidden = type!=='expense';
    $('#txnSourceLabel').textContent = c.sl || 'Tài khoản nguồn';
    $('#txnDestinationLabel').textContent = c.dl || 'Tài khoản đích';
    $('#txnDestinationHint').textContent = c.hint || '';
    const advanced=type==='expense';$('#txnBudgetRow').hidden=!advanced;$('#txnBillRow').hidden=!advanced;
    if(advanced){ensureBudgetOptions();ensureBillOptions()}
    if(type==='expense'||type==='income')renderCategories();
    syncPropertyRow();if(type==='expense'||type==='income')ensureProperties().then(renderPropertyOptions);
    const activeAssets=state.assets.filter(account=>account.active&&!isInvestAccount(account)&&account.group!=='provision'),activeDebts=state.debts.filter(account=>account.active);
    options($('#txnSourceAccount'), c.source === 'debt' ? activeDebts : activeAssets);
    options($('#txnDestinationAccount'), c.destination === 'debt' ? activeDebts : activeAssets);
    syncNewDebtor(type);
    if(state.prefillAccountId){if(c.source==='asset'&&activeAssets.some(a=>a.id===state.prefillAccountId)||c.source==='debt'&&activeDebts.some(a=>a.id===state.prefillAccountId))$('#txnSourceAccount').value=state.prefillAccountId;if(c.destination==='asset'&&activeAssets.some(a=>a.id===state.prefillAccountId)||c.destination==='debt'&&activeDebts.some(a=>a.id===state.prefillAccountId))$('#txnDestinationAccount').value=state.prefillAccountId;}
  }
  function renderAccounts() {
    const labels={defaultAsset:'Tài khoản tài sản',cashWalletAsset:'Tiền mặt',ccAsset:'Thẻ tín dụng',savingAsset:'Sổ tiết kiệm'};
    const icons={defaultAsset:'landmark',cashWalletAsset:'wallet',ccAsset:'credit-card',savingAsset:'piggy-bank'};
    const query=($('#walletSearch')?.value||'').trim().toLowerCase(), type=$('#walletTypeFilter')?.value||'', showActive=state.walletView==='active';
    const filtered=state.assets.filter(a=>isLiquidAccount(a)&&a.group!=='card'&&(!query||a.name.toLowerCase().includes(query))&&(!type||a.typeLabel===type)&&a.active===showActive);
    const liquid=state.assets.filter(a=>isLiquidAccount(a)&&a.group!=='card');$('#walletViewActiveCount').textContent=String(liquid.filter(a=>a.active).length);$('#walletViewInactiveCount').textContent=String(liquid.filter(a=>!a.active).length);$('#walletTotalLabel').textContent=showActive?'Tổng thanh khoản':'Tổng số dư các tài khoản đã tắt';$$('[data-wallet-view]').forEach(tab=>{const selected=tab.dataset.walletView===state.walletView;tab.classList.toggle('active',selected);tab.setAttribute('aria-selected',String(selected))});
    const pages=Math.max(1,Math.ceil(filtered.length/state.accountPageSize)); state.accountPage=Math.min(state.accountPage,pages);
    const start=(state.accountPage-1)*state.accountPageSize, visible=filtered.slice(start,start+state.accountPageSize);
    const walletRow=a => `<tr><td><button class="acc-cell account-history-link" data-open-account-history="${a.id}" title="Xem lịch sử ${esc(a.name)}"><div class="wallet-account-icon tone-${accountIconMeta(a).tone}">${iconTag(accountIconMeta(a))}</div><span>${esc(a.name)}</span>${memberChip(a)}<i class="account-link-arrow" data-lucide="chevron-right"></i></button></td><td class="money num-col">${money(a.balance)}</td><td><span class="status-badge ${a.active?'active':'inactive'}">${a.active?'Đang hoạt động':'Đã tắt'}</span></td><td>${esc(a.invest?investKindLabels[a.invest.kind]:a.sponsor?`Ví nguồn góp · ${a.sponsor}`:(labels[a.typeLabel]||'Khác'))}${partsText(a)}</td><td><div class="wallet-row-actions">${!a.active?`<button type="button" class="wallet-activate-btn" data-account-action="toggle" data-id="${a.id}" data-active="false" data-name="${esc(a.name)}" title="Kích hoạt lại tài khoản"><i data-lucide="power"></i> Kích hoạt lại</button>`:isInvestAccount(a)?`<button type="button" data-open-invest="${a.id}" title="Mở trang đầu tư: mua/bán, nạp/rút, hạch toán lãi/lỗ"><i data-lucide="trending-up"></i></button>`:`<button data-account-quick="transfer" data-id="${a.id}" title="Chuyển khoản từ ${esc(a.name)}" ${a.active?'':'disabled'}><i data-lucide="arrow-left-right"></i></button><button data-account-quick="expense" data-id="${a.id}" title="Ghi chép thu/chi cho ${esc(a.name)}" ${a.active?'':'disabled'}><i data-lucide="notebook-pen"></i></button><button type="button" data-account-action="toggle" data-id="${a.id}" data-active="true" data-name="${esc(a.name)}" title="Ngừng hoạt động"><i data-lucide="power-off"></i></button>`}<div class="account-action-menu"><button class="account-menu-trigger" data-account-menu="${a.id}" title="Tùy chọn"><i data-lucide="more-vertical"></i></button><div class="account-menu-popover"><button data-account-action="edit" data-id="${a.id}" data-name="${esc(a.name)}"><i data-lucide="pencil"></i>Chỉnh tài khoản</button><button data-account-action="toggle" data-id="${a.id}" data-active="${a.active}" data-name="${esc(a.name)}"><i data-lucide="${a.active?'power-off':'power'}"></i>${a.active?'Ngừng hoạt động':'Kích hoạt lại'}</button><button class="danger" data-account-action="delete" data-id="${a.id}" data-name="${esc(a.name)}"><i data-lucide="trash-2"></i>Xóa tài khoản</button></div></div></div></td></tr>`;
    $('#walletTableBody').innerHTML = visible.map(walletRow).join('') || '<tr><td colspan="5" class="api-empty">Không có tài khoản phù hợp.</td></tr>';
    const others=state.assets.filter(isOtherAsset);
    $('#otherTableBody').innerHTML=others.map(walletRow).join('')||'<tr><td colspan="5" class="api-empty">Chưa có tài sản khác.</td></tr>';
    $('#otherGrandTotal').textContent=money(others.filter(a=>a.active).reduce((sum,a)=>sum+Number(a.balance||0),0));
    const activeAssets=state.assets.filter(a=>a.active&&isLiquidAccount(a)),list = $('.accounts-card .account-list');
    if (list) list.innerHTML = activeAssets.slice(0,5).map(a => `<button class="account-row dashboard-account-link" data-open-dashboard-history="${a.id}" title="Xem lịch sử ${esc(a.name)}"><div class="acc-icon tone-${accountIconMeta(a).tone}">${iconTag(accountIconMeta(a))}</div><div class="acc-info"><span class="acc-name">${esc(a.name)}</span><span class="acc-type">${esc(a.group==='earmarked'?'Quỹ riêng':({ccAsset:'Thẻ tín dụng',cashWalletAsset:'Tiền mặt',defaultAsset:'Tài khoản'})[a.typeLabel]||'Khác')}${memberChip(a)}${partsText(a)}</span></div><span class="acc-balance ${+a.balance < 0 ? 'neg':'pos'}">${money(a.balance)}</span><i class="dashboard-account-arrow" data-lucide="chevron-right"></i></button>`).join('');
    const total = activeAssets.reduce((s,a) => s + Number(a.balance || 0), 0);
    if ($('.accounts-card .total-val')) $('.accounts-card .total-val').textContent = money(total);
    $('#walletGrandTotal').textContent=money(filtered.reduce((s,a)=>s+Number(a.balance||0),0)); $('#walletAccountCount').textContent=String(filtered.length); $('#walletPageRange').textContent=filtered.length?`${start+1} - ${Math.min(start+state.accountPageSize,filtered.length)}`:'0 - 0';
    ['walletFirstPage','walletPrevPage'].forEach(id=>$('#'+id).disabled=state.accountPage===1); ['walletNextPage','walletLastPage'].forEach(id=>$('#'+id).disabled=state.accountPage===pages);
    selectType(state.type);
  }
  const dayDiff=(from,to)=>Math.round((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/864e5);
  // Lãi đơn theo số ngày thực gửi / 365 (cách các ngân hàng VN tính cho tiền gửi có kỳ hạn và không kỳ hạn).
  const simpleInterest=(principal,rate,days)=>Math.max(0,Number(principal)||0)*(Number(rate)||0)/100*Math.max(0,days)/365;
  const rateText=v=>Number(v).toLocaleString('vi-VN',{maximumFractionDigits:2});
  const savingDate=v=>v?new Date(`${v}T00:00:00`).toLocaleDateString('vi-VN'):'—';
  function savingSettlement(saving,date,demandRate){
    const meta=saving.savingMeta||{},principal=Math.max(0,Number(saving.balance)||0),rate=Number(saving.interest)||0;
    if(!meta.startDate||!meta.maturityDate)return {mode:'manual',interest:0,label:'Không có kỳ hạn',detail:'Sổ chưa có ngày gửi và ngày đáo hạn nên không tự tính được lãi.',warning:'Nhập tiền lãi ngân hàng đã trả.'};
    if(!date||date<meta.startDate)return {mode:'invalid',interest:0,label:'Ngày không hợp lệ',detail:`Ngày tất toán phải từ ngày gửi ${savingDate(meta.startDate)} trở đi.`};
    if(date<meta.maturityDate){const days=dayDiff(meta.startDate,date);return {mode:'early',interest:Math.round(simpleInterest(principal,demandRate,days)),label:'Rút trước hạn',detail:`Còn ${dayDiff(date,meta.maturityDate)} ngày mới đáo hạn nên chỉ hưởng lãi không kỳ hạn: ${money(principal)} × ${rateText(demandRate)}% × ${days} ngày / 365.`}}
    const termDays=dayDiff(meta.startDate,meta.maturityDate),lateDays=dayDiff(meta.maturityDate,date);
    return {mode:lateDays?'late':'ontime',interest:Math.round(simpleInterest(principal,rate,termDays)+simpleInterest(principal,demandRate,lateDays)),label:lateDays?`Quá hạn ${lateDays} ngày`:'Đúng hạn',detail:`${money(principal)} × ${rateText(rate)}% × ${termDays} ngày / 365${lateDays?` + ${lateDays} ngày quá hạn × ${rateText(demandRate)}% không kỳ hạn`:''}.`,warning:rate?'':'Sổ chưa có lãi suất: cập nhật trong “Chỉnh sửa thông tin” hoặc nhập tiền lãi thực nhận.'};
  }
  function renderSavings(){
    const total=state.savings.reduce((sum,a)=>sum+Number(a.balance||0),0),active=state.savings.filter(a=>a.active),rated=active.filter(a=>Number(a.interest)>0&&Number(a.balance)>0),ratedBalance=rated.reduce((sum,a)=>sum+Number(a.balance),0),today=isoDate();
    $('#savingTotal').textContent=money(total); $('#savingAvgRate').textContent=ratedBalance?`${rateText(rated.reduce((sum,a)=>sum+Number(a.balance)*Number(a.interest),0)/ratedBalance)}%`:'—'; $('#savingActive').textContent=String(active.length);
    const showActive=state.savingView==='active',visible=state.savings.filter(a=>a.active===showActive);
    $('#savingViewActiveCount').textContent=String(active.length); $('#savingViewClosedCount').textContent=String(state.savings.length-active.length); document.querySelectorAll('[data-saving-view]').forEach(tab=>{const selected=tab.dataset.savingView===state.savingView;tab.classList.toggle('active',selected);tab.setAttribute('aria-selected',String(selected))});
    $('#savingsList').innerHTML=visible.map(a=>{const meta=a.savingMeta||{},settled=Boolean(meta.settledDate),start=meta.startDate?new Date(`${meta.startDate}T00:00:00`):null,maturity=meta.maturityDate?new Date(`${meta.maturityDate}T00:00:00`):null,now=new Date(),progress=start&&maturity?Math.max(0,Math.min(100,(now-start)/(maturity-start)*100)):0,projected=a.interest&&meta.startDate&&meta.maturityDate?simpleInterest(a.balance,a.interest,dayDiff(meta.startDate,meta.maturityDate)):null,[statusClass,statusLabel]=settled?['matured','Đã tất toán']:!a.active?['matured','Đã tắt']:meta.maturityDate&&meta.maturityDate<=today?['due','Đã đến hạn']:['active','Đang hoạt động'];return `<div class="sav-card"><div class="sav-card-header"><div class="sav-title-row"><div class="sav-icon bg-blue"><i data-lucide="piggy-bank"></i></div><div><p class="sav-name">${esc(a.name)}${memberChip(a)}</p><p class="sav-bank">${esc(meta.bank||'Tài khoản tiết kiệm Firefly')}</p></div></div><span class="sav-status ${statusClass}">${statusLabel}</span></div><div class="sav-card-body"><div class="sav-info-grid"><div class="sav-info-item"><span class="sav-info-label">Số dư hiện tại</span><span class="sav-info-val">${money(a.balance)}</span></div><div class="sav-info-item"><span class="sav-info-label">Lãi suất</span><span class="sav-info-val">${a.interest?`${rateText(a.interest)}% / năm`:'—'}</span></div><div class="sav-info-item"><span class="sav-info-label">Kỳ hạn</span><span class="sav-info-val">${meta.termMonths?`${meta.termMonths} tháng`:'—'}</span></div><div class="sav-info-item"><span class="sav-info-label">Ngày gửi</span><span class="sav-info-val">${savingDate(meta.startDate)}</span></div><div class="sav-info-item"><span class="sav-info-label">Ngày đáo hạn</span><span class="sav-info-val">${savingDate(meta.maturityDate)}</span></div><div class="sav-info-item"><span class="sav-info-label">Lãi dự kiến</span><span class="sav-info-val">${projected===null?'—':money(projected)}</span></div></div>${start&&maturity&&!settled?`<div class="sav-progress-wrap"><div class="sav-progress-labels"><span>Tiến độ kỳ hạn</span><span>${Math.round(progress)}%</span></div><div class="sav-progress-bar"><div class="sav-progress-fill" style="width:${progress}%"></div></div></div>`:''}${settled?`<div class="sav-interest-preview"><span>Tất toán ${savingDate(meta.settledDate)} về ${esc(meta.settledTo||'—')} · gốc ${money(meta.settledPrincipal)} + lãi</span><span class="sav-interest-val">${money(meta.settledInterest)}</span></div>`:''}</div>${settled?'':`<div class="sav-card-footer"><button class="sav-btn-secondary" data-edit-saving="${a.id}"><i data-lucide="pencil"></i> Chỉnh sửa thông tin</button>${a.active?`<button class="sav-btn-danger" data-settle-saving="${a.id}"><i data-lucide="log-out"></i> Tất toán</button>`:''}</div>`}</div>`}).join('')||`<div class="api-empty">${!state.savings.length?'Firefly chưa có tài khoản mang loại “Tài khoản tiết kiệm”.':showActive?'Không có sổ tiết kiệm nào đang hiệu lực.':'Chưa có sổ tiết kiệm nào đã tất toán.'}</div>`;
  }
  function transactionCategoryValue(category,subcategory=''){return `${subcategory?'child':'parent'}:${encodeURIComponent(category)}${subcategory?`:${encodeURIComponent(subcategory)}`:''}`}
  function parseTransactionCategoryValue(value){if(!value)return {category:'',subcategory:''};const [level,parent,child]=String(value).split(':');try{return {category:decodeURIComponent(parent||''),subcategory:level==='child'?decodeURIComponent(child||''):''}}catch{return {category:'',subcategory:''}}}
  function renderTransactionCategoryFilter(){const select=$('#txnCategoryFilter');if(!select)return;const selected=select.dataset.pending||select.value,groups=new Map();for(const transaction of state.txns){const path=transactionCategoryPath(transaction);if(!groups.has(path.category))groups.set(path.category,new Set());if(path.subcategory)groups.get(path.category).add(path.subcategory)}select.innerHTML='<option value="">Tất cả</option>'+[...groups].sort(([a],[b])=>a.localeCompare(b,'vi')).map(([parent,children])=>`<option value="${esc(transactionCategoryValue(parent))}">${esc(parent)}</option>${[...children].sort((a,b)=>a.localeCompare(b,'vi')).map(child=>`<option value="${esc(transactionCategoryValue(parent,child))}">↳ ${esc(child)}</option>`).join('')}`).join('');if(selected&&[...select.options].some(option=>option.value===selected))select.value=selected;delete select.dataset.pending}
  function syncTransactionHash(){if(!$('#page-transactions').classList.contains('active'))return;const params=new URLSearchParams(),type=$('#txnTypeFilter').value,category=parseTransactionCategoryValue($('#txnCategoryFilter').value),period=$('#txnPeriod').value,account=$('#txnAccountFilter').value,search=$('#txnSearch').value.trim();if(period!=='30')params.set('period',period);if(type)params.set('type',type);if(category.category)params.set('category',category.category);if(category.subcategory)params.set('subcategory',category.subcategory);if(account)params.set('account',account);if(search)params.set('search',search);history.replaceState(null,'',`#transactions${params.size?`?${params}`:''}`)}
  // Báo cáo › Ngân sách chỉ để XEM tình hình ngân sách của các nhóm; thiết lập hạn mức ở Cài đặt › Ngân sách nhóm.
  async function loadBudgets(){
    const host=$('#groupBudgetView');host.innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';
    try{
      if(!state.profiles.length)await loadProfiles();
      const list=(await api('/group-budgets')).data,select=$('#budgetGroupSelect');state.budgetGroups=list.groups;
      select.innerHTML=list.groups.map(group=>`<option value="${esc(group.id)}">${esc(group.name)}${group.hasBudget?'':' (chưa thiết lập)'}</option>`).join('');
      const pick=list.groups.find(group=>group.id===state.budgetGroupId)||list.groups.find(group=>group.id===list.currentId)||list.groups.find(group=>group.hasBudget)||list.groups[0];
      state.budgetGroupId=pick?.id||'';select.value=state.budgetGroupId;$('#budgetGroupWrap').hidden=list.groups.length<2;$('#budgetOpenSettings').hidden=!list.canEdit;
      if(!state.budgetGroupId){host.innerHTML=`<div class="api-empty">Hồ sơ này chưa thuộc nhóm nào có ngân sách.${list.canEdit?' Tạo nhóm ở Cài đặt › Nhóm hồ sơ rồi thiết lập ngân sách ở Cài đặt › Ngân sách nhóm.':''}</div>`;return}
      await loadGroupBudget();
    }catch(error){host.innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`}
  }
  function openBudgetSettings(groupId){state.settingsSection='budgets';if(groupId)state.budgetSettingsGroup=groupId;state.loadedAt.settings=0;$('#nav-settings').click()}
  // ===== Ngân sách chung của nhóm (ví dụ Cả nhà): tổng chi sinh hoạt và từng hạng mục, tính tự động từ chi của mọi thành viên =====
  const GB_LEVELS={over:'Vượt hạn mức',warn:'Sắp hết',pace:'Đà chi sẽ vượt',ok:'Trong hạn mức',none:'Chưa đặt hạn mức'};
  const monthShort=month=>`T${Number(month.slice(5))}/${month.slice(0,4)}`;
  const gbMembers=members=>Object.entries(members||{}).filter(([,amount])=>amount>0).sort((a,b)=>b[1]-a[1]).map(([label,amount])=>`<span class="gb-member">${memberChip({profileLabel:label})} ${money(amount)}</span>`).join('');
  const gbHead=(scope,name,level)=>`<button type="button" class="gb-head gb-open" data-gb-open="${esc(scope)}" title="Xem các giao dịch của ngân sách này"><strong>${esc(name)}</strong><span class="gb-chip ${level}">${GB_LEVELS[level]||''}</span><i data-lucide="chevron-right"></i></button>`;
  const gbDetail=(item,data)=>{
    if(!(item.limit>0))return `Đã chi <b>${money(item.spent)}</b> · chưa đặt hạn mức`;
    const left=item.remaining>=0?`còn ${money(item.remaining)}`:`vượt ${money(-item.remaining)}`;
    return `Đã chi <b>${money(item.spent)}</b> / ${money(item.limit)} · ${left} (${Math.round(item.percent)}%)${data.current&&item.projected!==null?` · dự kiến cuối tháng ${money(Math.round(item.projected))}`:''}`;
  };
  // Một dòng ngân sách (tổng, thành viên hoặc hạng mục): chỉ xem; bấm tiêu đề để mở các giao dịch của dòng đó.
  function gbLine(item,data,total=false){
    const width=item.limit>0?Math.min(100,item.percent):0;
    const sub=item.average>0?`<div class="gb-sub">Chi bình quân 12 tháng: ${money(Math.round(item.average))}/tháng${item.spike?` · đã bỏ tháng đột biến ${monthShort(item.spike.month)} (${money(Math.round(item.spike.amount))})`:''}</div>`:'';
    return `<div class="gb-row ${item.level} ${total?'total':''}">${gbHead(item.scope,item.name,item.level)}<div class="gb-bar ${item.level}"><i style="width:${width}%"></i></div><div class="gb-detail">${gbDetail(item,data)}</div>${sub}${item.regular?'<div class="gb-sub">Luôn tính vào ngân sách tháng (khoản lớn không tách sang Chi lớn một lần).</div>':''}<div class="gb-members">${gbMembers(item.members)}</div></div>`;
  }
  // Chi lớn một lần: khoản chi sinh hoạt từ ngưỡng trở lên hoặc khớp từ khóa "một lần trong năm", tách khỏi ngân sách tháng và theo dõi theo năm.
  function gbBig(data){
    const big=data.big,width=big.limit>0?Math.min(100,big.percent):0,left=big.remaining>=0?`còn ${money(big.remaining)}`:`vượt ${money(-big.remaining)}`;
    const detail=big.limit>0?`Đã chi <b>${money(big.spent)}</b> / ${money(big.limit)} · ${left} (${Math.round(big.percent)}%)`:`Đã chi <b>${money(big.spent)}</b> trong năm · chưa đặt hạn mức năm`;
    const items=big.items.map(item=>`<li><span class="gb-date">${formatDay(item.date)}</span><span class="gb-desc">${esc(item.description||'(không có diễn giải)')}<small>${esc(item.category)}${item.subcategory?` › ${esc(item.subcategory)}`:''} · ${esc(item.reason||'')}</small></span>${memberChip({profileLabel:item.member})}<b>${money(item.amount)}</b></li>`).join('');
    const keywords=data.annualKeywords.length?`<div class="gb-keywords"><span class="gb-sub">Chi một lần trong năm (từ khóa):</span>${data.annualKeywords.map(word=>`<span class="gb-keyword">${esc(word)}</span>`).join('')}</div>`:'';
    return `<div class="gb-row ${big.level} big">${gbHead('big',big.name,big.level)}<div class="gb-bar ${big.level}"><i style="width:${width}%"></i></div><div class="gb-detail">${detail}</div><div class="gb-sub">Khoản chi sinh hoạt từ ${money(data.threshold)} trở lên, các khoản chỉ chi một lần mỗi năm (lì xì, Tết, đăng kiểm...) và mọi khoản chi bảo hiểm tính riêng theo năm, không nằm trong ngân sách tháng.${big.average>0?` Tổng 12 tháng gần nhất: ${money(Math.round(big.average))}.`:''}</div>${keywords}${items?`<ul class="gb-big-list">${items}</ul>`:'<div class="api-empty">Năm nay chưa có khoản chi lớn nào.</div>'}</div>`;
  }
  function renderGroupBudget(){
    const data=state.groupBudget;if(!data)return;
    const living=data.living,members=data.members.filter(item=>item.limit>0||item.spent>0),categories=data.categories.filter(item=>item.limit>0||item.spent>0);
    const notice=!data.hasBudget?`<div class="gb-notice">Nhóm ${esc(data.groupName)} chưa thiết lập ngân sách.${data.canEdit?` Gợi ý theo chi bình quân ${data.averageMonths} tháng gần nhất: <b>${money(data.suggested.living)}</b>/tháng cho chi sinh hoạt. <button type="button" class="btn-save compact-btn" data-gb-settings>Thiết lập ngân sách</button>`:' Chủ tài khoản sẽ thiết lập.'}</div>`:'';
    const byMember=gbMembers(data.byMember),monthBig=data.big.monthItems||[],monthBigText=monthBig.length?`<p class="gb-sub">Tháng này có ${monthBig.length} khoản chi lớn (${money(monthBig.reduce((sum,item)=>sum+item.amount,0))}: ${monthBig.slice(0,3).map(item=>esc(item.description||item.category)).join(', ')}) được tính ở mục Chi lớn một lần, không nằm trong ngân sách tháng.</p>`:'';
    const allocated=data.allocated>0?`<p class="gb-sub">Đã phân bổ cho thành viên ${money(data.allocated)} / ${money(living.limit)} của quỹ chung${data.allocated>living.limit?' (vượt quỹ chung)':` (còn ${money(living.limit-data.allocated)} chưa phân bổ)`}. Quỹ chung là giới hạn thật; phần của từng người để biết ai đang dùng nhiều.</p>`:'';
    $('#groupBudgetView').innerHTML=`<div class="gb-intro"><h3>Ngân sách · ${esc(data.groupName)} · ${monthShort(data.month)}</h3><p>Tính tự động từ chi tiêu thật của mọi thành viên (bỏ đầu tư, trả nợ, chuyển nội bộ), chung một quỹ: ai chi trước thì phần còn lại của người sau ít đi. ${data.current?`Hôm nay là ngày ${data.day}/${data.days} của tháng. `:''}Hạn mức đặt ở Cài đặt › Ngân sách nhóm.</p>${byMember?`<div class="gb-members">Đã chi theo người: ${byMember}</div>`:''}${monthBigText}${data.spikes.length?`<p class="gb-sub">Hạn mức gợi ý đã bỏ các tháng đột biến (sự kiện một năm một lần như Tết) khỏi mức bình quân: ${data.spikes.map(item=>`${esc(item.name)} ${monthShort(item.month)} ${money(Math.round(item.amount))}`).join('; ')}.</p>`:''}</div>${notice}${gbLine(living,data,true)}${members.length?`<h4 class="gb-title">Theo thành viên</h4>${allocated}${members.map(item=>gbLine(item,data)).join('')}`:''}${gbBig(data)}<h4 class="gb-title">Theo hạng mục</h4>${categories.map(item=>gbLine(item,data)).join('')||'<div class="api-empty">Tháng này chưa có khoản chi sinh hoạt nào.</div>'}`;
    lucide.createIcons();
  }
  async function loadGroupBudget(){
    const host=$('#groupBudgetView'),month=$('#budgetMonth').value||currentMonth();host.innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';
    try{state.groupBudget=(await api(`/group-budget?month=${month}&group=${encodeURIComponent(state.budgetGroupId)}`)).data;renderGroupBudget()}
    catch(error){host.innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`}
  }
  const txnRange=()=>state.txnBudgetFilter?{start:state.txnBudgetFilter.start,end:state.txnBudgetFilter.end}:historyRange();
  const budgetScoped=list=>{
    const filter=state.txnBudgetFilter;if(!filter)return list;
    const picked=list.filter(item=>filter.ids.has(`${item.id}:${item.journalId}`));
    return filter.groupBy?picked.sort((a,b)=>transactionCategoryPath(a).category.localeCompare(transactionCategoryPath(b).category,'vi')||String(b.date).localeCompare(String(a.date))):picked.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  };
  function renderBudgetFilterBar(){
    const bar=$('#txnBudgetBar'),filter=state.txnBudgetFilter;if(!bar)return;
    if(!filter){bar.hidden=true;bar.innerHTML='';return}
    const picked=state.txns.filter(item=>filter.ids.has(`${item.id}:${item.journalId}`)),total=picked.reduce((sum,item)=>sum+Number(item.amount||0),0),groups=new Map();
    for(const item of picked){const name=transactionCategoryPath(item).category;groups.set(name,(groups.get(name)||0)+Number(item.amount||0))}
    const chips=filter.groupBy?[...groups].sort((a,b)=>b[1]-a[1]).map(([name,amount])=>`<span class="budget-chip">${esc(name)} <b>${money(amount)}</b></span>`).join(''):'';
    bar.innerHTML=`<div class="txn-budget-head"><i data-lucide="wallet-cards"></i><span>Đang xem theo ngân sách: <b>${esc(filter.label)}</b> · ${picked.length} khoản · ${money(total)}</span><button type="button" data-clear-budget-filter>Bỏ lọc</button></div>${chips?`<div class="txn-budget-chips">${chips}</div>`:''}`;bar.hidden=false;
  }
  function clearBudgetFilter(){if(!state.txnBudgetFilter)return false;state.txnBudgetFilter=null;const bar=$('#txnBudgetBar');if(bar){bar.hidden=true;bar.innerHTML=''}return true}
  async function openBudgetHistory(scope){
    const data=state.groupBudget;if(!data)return;
    const lastDay=iso=>{const [year,month]=iso.split('-').map(Number);return isoDate(new Date(year,month,0))};
    let line,start=`${data.month}-01`,end=lastDay(data.month),label,groupBy=false;
    if(scope==='living'){line=data.living;label=`${line.name} ${monthShort(data.month)}`;groupBy=true}
    else if(scope==='big'){line=data.big;start=`${data.big.year}-01-01`;end=`${data.big.year}-12-31`;label=line.name;groupBy=true}
    else{line=[...data.categories,...data.members].find(item=>item.scope===scope);if(!line)return;label=`${line.name} ${monthShort(data.month)}`}
    if(!(line.ids||[]).length)return toast('Ngân sách này chưa có giao dịch nào trong kỳ.',true);
    state.txnBudgetFilter={label,ids:new Set(line.ids),start,end,groupBy};
    $('#txnSearch').value='';state.searchResults=null;state.searchMeta=null;$('#txnAccountFilter').value='';$('#txnTypeFilter').value='';const category=$('#txnCategoryFilter');category.value='';delete category.dataset.pending;const member=$('#txnMemberFilter');if(member)member.value='';
    state.txnPageSize=50;if($('#txnPageSize'))$('#txnPageSize').value='50';state.loadedAt.transactions=Date.now();
    $('#nav-transactions').click();await loadHistory();syncTransactionHash();
  }
  // Đổi bất kỳ bộ lọc nào ở trang lịch sử thì thôi lọc theo ngân sách (chạy trước các xử lý lọc có sẵn).
  const dropBudgetFilter=()=>{if(clearBudgetFilter())setTimeout(()=>loadHistory(),0)};$('.txn-filter-bar').addEventListener('change',dropBudgetFilter,true);$('.txn-filter-bar').addEventListener('input',dropBudgetFilter,true);
  $('#txnBudgetBar').addEventListener('click',async event=>{if(!event.target.closest('[data-clear-budget-filter]'))return;clearBudgetFilter();await loadHistory()});
  $('#groupBudgetView').addEventListener('click',event=>{
    const open=event.target.closest('[data-gb-open]');if(open)return openBudgetHistory(open.dataset.gbOpen);
    if(event.target.closest('[data-gb-settings]'))openBudgetSettings(state.budgetGroupId);
  });
  $('#budgetGroupSelect').addEventListener('change',event=>{state.budgetGroupId=event.target.value;loadGroupBudget()});
  $('#budgetOpenSettings').addEventListener('click',()=>openBudgetSettings(state.budgetGroupId));
  // Banner ở Trang chủ: ngân sách chung đang ở mức chú ý trở lên (hồ sơ thuộc nhóm hoặc đang xem nhóm).
  async function loadBudgetAlerts(){
    const box=$('#budgetBanner');if(!box)return;
    try{
      const alerts=(await api('/budget/alerts')).data;
      if(!alerts.length){box.hidden=true;box.innerHTML='';return}
      box.innerHTML=alerts.map(alert=>{
        const living=alert.living,others=alert.lines.filter(line=>line.name!==living.name),names=others.slice(0,4).map(line=>line.name).join(', ');
        const main=living.level==='over'?`Chi sinh hoạt đã vượt hạn mức: ${money(living.spent)} / ${money(living.limit)} (${Math.round(living.percent)}%)`:living.level==='warn'?`Chi sinh hoạt đã dùng ${Math.round(living.percent)}%, còn ${money(living.remaining)}`:living.level==='pace'?`Theo đà chi, sinh hoạt sẽ vượt hạn mức: dự kiến ${money(Math.round(living.projected))} / ${money(living.limit)}`:`${others.length} hạng mục cần chú ý`;
        return `<div class="budget-banner ${alert.level}"><i data-lucide="${alert.level==='over'?'octagon-alert':'triangle-alert'}"></i><div><b>Ngân sách ${esc(alert.groupName)} ${monthShort(alert.month)}</b><span>${main}${others.length&&living.level!=='none'&&names?` · ${others.length} hạng mục cần chú ý: ${esc(names)}${others.length>4?'…':''}`:''}</span></div><button type="button" data-budget-open="${esc(alert.groupId)}">Xem chi tiết</button></div>`;
      }).join('');box.hidden=false;lucide.createIcons();
    }catch{box.hidden=true}
  }
  $('#budgetBanner').addEventListener('click',event=>{const button=event.target.closest('[data-budget-open]');if(!button)return;if(button.dataset.budgetOpen===state.currentProfileId)return openReportView('budget');location.hash='#reports-budget';switchProfile(button.dataset.budgetOpen)});
  // Cảnh báo ngay lúc nhập một khoản chi: nó làm ngân sách chung của nhóm thay đổi thế nào (chỉ khi thêm mới).
  let budgetCheckTimer=null,budgetCheckSeq=0;
  function budgetWarnText(group,item){
    const base=`Ngân sách ${esc(group.groupName)} ${monthShort(group.month)} · ${esc(item.name)}: ${money(item.spentAfter)} / ${money(item.limit)} (${Math.round(item.percentAfter)}%)`;
    if(item.remainingAfter<0)return `${base}. Vượt hạn mức ${money(-item.remainingAfter)}.`;
    if(item.remainingAfter===0)return `${base}. Hết ngân sách.`;
    if(item.levelAfter==='warn')return `${base}. Sắp hết, còn ${money(item.remainingAfter)}.`;
    return `${base}. Theo đà chi hiện tại, tháng này sẽ vượt hạn mức.`;
  }
  async function runBudgetCheck(){
    const box=$('#txnBudgetWarn');if(!box)return;const hide=()=>{box.hidden=true;box.innerHTML=''};
    if(state.type!=='expense'||state.editingTransactionId||!$('#addTxnModal').classList.contains('open'))return hide();
    const amount=readAmountInput(),category=$('#txnCategory').value,parsed=parseVietnamDateTime($('#txnDate').value);
    if(!(amount>0)||!category||!parsed)return hide();
    const seq=++budgetCheckSeq;
    try{
      const groups=(await api(`/budget/check?amount=${amount}&category=${encodeURIComponent(category)}&description=${encodeURIComponent($('#txnNote')?.value||'')}&tags=${encodeURIComponent($('#txnTags')?.value||'')}&date=${parsed.iso.slice(0,10)}`)).data;if(seq!==budgetCheckSeq)return;
      const order=['over','warn','pace'],lines=[];
      for(const group of groups){const risky=group.items.filter(item=>order.includes(item.levelAfter)).sort((a,b)=>order.indexOf(a.levelAfter)-order.indexOf(b.levelAfter));if(risky.length)lines.push({level:risky[0].levelAfter,html:budgetWarnText(group,risky[0])})}
      if(!lines.length)return hide();
      box.className=`budget-warn ${lines.sort((a,b)=>order.indexOf(a.level)-order.indexOf(b.level))[0].level}`;box.innerHTML=lines.map(line=>`<div><i data-lucide="${line.level==='over'?'octagon-alert':'triangle-alert'}"></i><span>${line.html}</span></div>`).join('');box.hidden=false;lucide.createIcons();
    }catch{hide()}
  }
  const scheduleBudgetCheck=()=>{clearTimeout(budgetCheckTimer);budgetCheckTimer=setTimeout(runBudgetCheck,350)};
  // Ô "Chi lớn / chỉ chi một lần trong năm": bật/tắt thẻ "chi lớn năm" trong ô Thẻ; ngân sách nhận khoản này vào Chi lớn theo năm nhờ từ khóa cùng tên.
  const BIG_TAG='chi lớn năm',tagValues=()=>$('#txnTags').value.split(',').map(item=>item.trim()).filter(Boolean);
  function syncBigFlag(){const box=$('#txnBigFlag');if(box)box.checked=tagValues().some(item=>item.toLowerCase()===BIG_TAG)}
  $('#txnBigFlag').addEventListener('change',()=>{const rest=tagValues().filter(item=>item.toLowerCase()!==BIG_TAG);if($('#txnBigFlag').checked)rest.push(BIG_TAG);$('#txnTags').value=rest.join(', ');scheduleBudgetCheck()});
  $('#txnTags').addEventListener('input',()=>{syncBigFlag();scheduleBudgetCheck()});
  ['input','change','click'].forEach(name=>$('#addTxnModal').addEventListener(name,scheduleBudgetCheck));
  function billStatus(row){
    if(!row.active)return {className:'paused',label:'Tạm dừng'};
    if(row.paid)return {className:'paid',label:`Đã thanh toán ${row.paidDates.map(item=>formatDay(item.date)).join(', ')}`};
    if(!row.nextDate)return {className:'',label:'Chưa xác định kỳ tới'};
    const days=Math.round((new Date(`${row.nextDate}T00:00:00`)-new Date(isoDate()+'T00:00:00'))/86400000);
    if(days<0)return {className:'overdue',label:`Quá hạn ${Math.abs(days)} ngày`};
    if(days===0)return {className:'due',label:'Đến hạn hôm nay'};
    return {className:days<=7?'due':'',label:`Còn ${days} ngày`};
  }
  function renderBills(){
    const summary=state.billSummary;
    if(summary){$('#billExpected').textContent=money(summary.expected);$('#billPaidCount').textContent=`${summary.paid} hóa đơn`;$('#billUnpaidCount').textContent=`${summary.unpaid} hóa đơn`}
    $('#billList').innerHTML=state.bills.map(row=>{
      const status=billStatus(row),amount=row.amountMin===row.amountMax?money(row.amountMin):`${money(row.amountMin)} – ${money(row.amountMax)}`;
      return `<div class="bill-row ${status.className}"><div class="bill-icon tone-${categoryIconMeta(row.name).tone}">${iconTag(categoryIconMeta(row.name))}</div><div class="bill-info"><span class="bill-name">${esc(row.name)}${memberChip(row)}</span><span class="bill-meta">${esc(row.repeatLabel)}${row.skip?` · bỏ ${row.skip} kỳ`:''} · kỳ tới ${formatDay(row.nextDate)}${row.rule?.auto?` · <span class="bill-auto-tag" title="Máy chủ tự ghi giao dịch mỗi kỳ đến hạn">tự động ${row.rule.direction==='invest'?`chuyển ${esc(row.rule.accountName)} → ${esc(row.rule.targetName)}`:`${row.rule.direction==='income'?'thu vào':'chi từ'} ${esc(row.rule.accountName)}`}</span>`:''}</span></div><span class="bill-status ${status.className}">${esc(status.label)}</span><span class="bill-amount">${amount}</span><div class="bill-actions"><button data-bill-action="pay" data-id="${row.id}" title="Ghi chép thanh toán"><i data-lucide="notebook-pen"></i></button><button data-bill-action="edit" data-id="${row.id}" title="Chỉnh sửa"><i data-lucide="pencil"></i></button><button class="danger" data-bill-action="delete" data-id="${row.id}" title="Xóa"><i data-lucide="trash-2"></i></button></div></div>`;
    }).join('')||'<div class="api-empty">Chưa có hóa đơn định kỳ nào. Bấm “Thêm hóa đơn” để theo dõi tiền nhà, internet, học phí...</div>';
    lucide.createIcons();
  }
  async function loadBills(){
    const month=$('#billMonth').value||currentMonth();
    $('#billList').innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';
    try{const result=await api(`/bills?month=${month}`);state.bills=result.data.rows;state.billSummary=result.data.summary;state.billOptions=result.data.rows;state.loadedAt.bills=Date.now();renderBills()}
    catch(error){$('#billList').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`;toast(error.message,true)}
  }
  async function ensureBudgetOptions(){
    if(state.budgetOptions)return fillBudgetSelect();
    try{const result=await api(`/budgets?month=${currentMonth()}`);state.budgetOptions=result.data.rows;fillBudgetSelect()}catch(error){}
  }
  function fillBudgetSelect(){
    const select=$('#txnBudget'),current=select.value,currentLabel=select.selectedOptions[0]?.textContent||'';
    select.innerHTML='<option value="">Không thuộc ngân sách nào</option>'+(state.budgetOptions||[]).filter(item=>item.active).map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join('');
    if(!current)return;
    if(![...select.options].some(option=>option.value===current))select.add(new Option(currentLabel||'Ngân sách đã tắt',current));
    select.value=current;
  }
  async function ensureBillOptions(){
    if(state.billOptions)return fillBillSelect();
    try{const result=await api(`/bills?month=${currentMonth()}`);state.billOptions=result.data.rows;fillBillSelect()}catch(error){}
  }
  function fillBillSelect(){
    const select=$('#txnBill'),current=select.value,currentLabel=select.selectedOptions[0]?.textContent||'';
    select.innerHTML='<option value="">Không thuộc hóa đơn nào</option>'+(state.billOptions||[]).filter(item=>item.active).map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join('');
    if(!current)return;
    if(![...select.options].some(option=>option.value===current))select.add(new Option(currentLabel||'Hóa đơn đã tắt',current));
    select.value=current;
  }
  function setAdvancedOpen(open){$('#txnAdvanced').hidden=!open;$('#txnMoreDetail').textContent=open?'Ẩn chi tiết':'Thêm chi tiết'}
  function renderSearchBanner(){
    const banner=$('#txnSearchBanner'),meta=state.searchMeta;
    if(!meta){banner.hidden=true;return}
    banner.hidden=false;
    $('#txnSearchBannerText').textContent=`Tìm “${meta.query}” trong toàn bộ dữ liệu · ${Number(meta.total).toLocaleString('vi-VN')} kết quả`;
    $('#txnSearchPager').hidden=meta.pages<=1;
    $('#txnSearchPageLabel').textContent=`${meta.page}/${meta.pages}`;
    $('#txnSearchPrev').disabled=meta.page<=1;$('#txnSearchNext').disabled=meta.page>=meta.pages;
  }
  async function runSearch(page=1){
    const query=($('#txnSearch').value||'').trim();
    if(query.length<2)return clearSearch();
    $('#txnSearchBanner').hidden=false;$('#txnSearchBannerText').textContent='Đang tìm trong toàn bộ dữ liệu…';$('#txnSearchPager').hidden=true;
    try{const result=await api(`/search?query=${encodeURIComponent(query)}&page=${page}`);state.searchResults=result.data;state.searchMeta=result.meta;state.txnPage=1;renderTransactions();lucide.createIcons()}
    catch(error){state.searchResults=null;state.searchMeta=null;toast(error.message,true);renderTransactions();lucide.createIcons()}
  }
  function clearSearch(){state.searchResults=null;state.searchMeta=null;state.txnPage=1;renderTransactions();lucide.createIcons()}
  function transactionRowBalances(){
    const balances=new Map(),running=new Map(),accounts=[...state.assets,...state.debts];
    const openAccount=id=>{
      if(id===null||id===undefined||id==='')return null;
      const key=String(id);
      if(!running.has(key)){const account=accounts.find(item=>String(item.id)===key);if(!account)return null;running.set(key,Number(account.balance||0))}
      return key;
    };
    for(const t of state.txns){
      const amount=Number(t.amount||0),effects=[];
      if(t.type==='deposit')effects.push([t.destinationId,amount]);
      else if(t.type==='withdrawal')effects.push([t.sourceId,-amount]);
      else if(t.type==='transfer'){effects.push([t.sourceId,-amount]);effects.push([t.destinationId,amount])}
      for(const [accountId,delta] of effects){
        const key=openAccount(accountId);if(key===null)continue;
        const before=running.get(key);
        balances.set(`${t.id}:${t.journalId}:${key}`,before);
        running.set(key,before-delta);
      }
    }
    return balances;
  }
  // Xem lịch sử của tài khoản đầu tư: tổng thu/chi không phản ánh gì (chuyển khoản không tính), nên đổi sang nạp/rút và lãi/lỗ.
  const PNL_CATEGORIES=['lãi lỗ đầu tư','tiền lãi','thua lỗ đầu tư'],investKindName={gold:'Vàng',securities:'Chứng khoán',forex:'Ngoại tệ',realEstate:'Bất động sản'};
  function transferLabel(transaction,account){
    if(!account)return {category:'Chuyển khoản',subcategory:''};
    const trade=/\[FINWEALTH_TRADE\]\{[^\n]*?"side":"(buy|sell)"/.exec(transaction.notes||''),incoming=String(transaction.destinationId)===String(account.id);
    const land=account.group==='realEstate';return {category:trade?(trade[1]==='buy'?'Mua':'Bán'):(incoming?(land?'Đầu tư thêm':'Nạp tiền'):(land?'Thu tiền về':'Rút tiền')),subcategory:investKindName[account.group]||''};
  }
  function renderTransactionSummary(rows,income,expense,account){
    const labels=account?['Nạp / mua vào','Rút / bán ra','Lãi/lỗ hạch toán']:['Tổng thu','Tổng chi','Số dư'],id=account&&String(account.id);
    $$('.txn-summary-strip .strip-label').forEach((node,index)=>{node.textContent=labels[index]});
    $('.txn-summary-strip').classList.toggle('invest-mode',Boolean(account));
    if(!account){$('#totalIncome').textContent=money(income);$('#totalExpense').textContent=money(expense);const net=$('#netBalance');net.textContent=money(income-expense);net.className='strip-val';return}
    let moneyIn=0,moneyOut=0,pnl=0;
    for(const row of rows){
      const amount=Number(row.amount)||0,profit=PNL_CATEGORIES.includes(String(row.category||'').toLowerCase());
      if(profit)pnl+=row.type==='deposit'?amount:row.type==='withdrawal'?-amount:0;
      else if(String(row.destinationId)===id)moneyIn+=amount;
      else if(String(row.sourceId)===id)moneyOut+=amount;
    }
    $('#totalIncome').textContent=money(moneyIn);$('#totalExpense').textContent=money(moneyOut);
    const net=$('#netBalance');net.textContent=`${pnl>0?'+':''}${money(pnl)}`;net.className=`strip-val ${pnl<0?'neg':pnl>0?'pos':''}`;
  }
  function renderInvestNote(account){
    const note=$('#txnInvestNote');
    if(!account){note.hidden=true;note.innerHTML='';return}
    note.hidden=false;note.innerHTML=`<i data-lucide="trending-up"></i><span><b>${esc(account.name)}</b> là tài khoản đầu tư (${investKindName[account.group]}). Mua/bán, nạp/rút và hạch toán lãi/lỗ thực hiện ở tab Đầu tư.</span><button type="button" class="health-link-btn" data-invest-open="${account.id}"><i data-lucide="arrow-right"></i> Mở trang tài khoản</button>`;
  }
  function renderTransactions() {
    renderTransactionCategoryFilter();
    renderBudgetFilterBar();
    renderSearchBanner();
    const searching=Array.isArray(state.searchResults),source=searching?state.searchResults:state.txns;
    const rowBalances=searching?new Map():transactionRowBalances();
    const filterAccountId=$('#txnAccountFilter')?.value||'',filterAccount=filterAccountId?state.assets.find(item=>String(item.id)===filterAccountId):null,investAccount=filterAccount&&isInvestAccount(filterAccount)&&!searching?filterAccount:null;
    const memberSelect=$('#txnMemberFilter'),memberLabels=[...new Set(state.txns.map(item=>item.profileLabel).filter(Boolean))];
    if(memberSelect){$('#txnMemberWrap').hidden=!memberLabels.length;if(memberLabels.length&&memberSelect.options.length!==memberLabels.length+1){const keep=memberSelect.value;memberSelect.innerHTML='<option value="">Tất cả</option>'+memberLabels.map(label=>`<option value="${esc(label)}">${esc(label)}</option>`).join('');memberSelect.value=memberLabels.includes(keep)?keep:''}}
    const memberFilter=memberLabels.length?memberSelect?.value||'':'';
    const query=searching?'':($('#txnSearch')?.value||'').trim().toLowerCase(),accountId=$('#txnAccountFilter')?.value||'',type=$('#txnTypeFilter')?.value||'',categoryFilter=parseTransactionCategoryValue($('#txnCategoryFilter')?.value||''),filtered=budgetScoped(source.filter(t=>{const path=transactionCategoryPath(t);return (!query||`${t.description} ${path.category} ${path.subcategory} ${t.sourceName} ${t.destinationName}`.toLowerCase().includes(query))&&(!accountId||String(t.sourceId)===accountId||String(t.destinationId)===accountId)&&(!type||t.type===type)&&(!memberFilter||t.profileLabel===memberFilter)&&(!categoryFilter.category||path.category===categoryFilter.category)&&(!categoryFilter.subcategory||path.subcategory===categoryFilter.subcategory)}));
    if(state.focusTxnId){const index=filtered.findIndex(t=>String(t.id)===state.focusTxnId);if(index>=0)state.txnPage=Math.floor(index/state.txnPageSize)+1}
    const pages=Math.max(1,Math.ceil(filtered.length/state.txnPageSize));state.txnPage=Math.min(state.txnPage,pages);const start=(state.txnPage-1)*state.txnPageSize,visible=filtered.slice(start,start+state.txnPageSize);
    $('#txnTableBody').innerHTML = visible.map(t => { const inc=t.type==='deposit', exp=t.type==='withdrawal', touches=[t.sourceId,t.destinationId].map(String),accountId=filterAccountId&&touches.includes(filterAccountId)?filterAccountId:String(inc?t.destinationId:t.sourceId),accountName=t.type==='transfer'?`${t.sourceName} → ${t.destinationName}`:(accountId===String(t.destinationId)?t.destinationName:t.sourceName),account=[...state.assets,...state.debts].find(item=>String(item.id)===accountId),path=t.type==='transfer'?transferLabel(t,investAccount):DEBT_UI_LABELS[transactionUiType(t)]?{category:DEBT_UI_LABELS[transactionUiType(t)],subcategory:''}:transactionCategoryPath(t);return `<tr data-txn-row="${t.id}"><td class="date-cell">${new Date(t.date).toLocaleDateString('vi-VN')}</td><td><div class="txn-category-icon tone-${transactionIconMeta(t).tone}">${iconTag(transactionIconMeta(t))}</div><span class="txn-category-label">${esc(path.category)}${path.subcategory?`<small>${esc(path.subcategory)}</small>`:''}</span></td><td class="num-col ${inc?'pos':exp?'neg':''}">${inc?'+':exp?'-':''}${money(t.amount)}</td><td><div class="mini-acc txn-account-cell"><i data-lucide="wallet"></i><div><span>${esc(accountName)}${memberChip(t)}</span>${account&&rowBalances.has(`${t.id}:${t.journalId}:${accountId}`)?`<small class="txn-account-balance ${Number(rowBalances.get(`${t.id}:${t.journalId}:${accountId}`))<0?'neg':''}">Số dư${t.type==='transfer'?` ${esc(account.name)}`:''}: ${money(rowBalances.get(`${t.id}:${t.journalId}:${accountId}`))}</small>`:''}</div></div></td><td class="note-cell">${originBadge(t)}${esc(t.description||'—')}</td><td><div class="txn-row-actions"><button data-txn-action="clone" data-id="${t.id}" data-journal="${t.journalId}" title="Nhân bản"><i data-lucide="copy-plus"></i></button><button data-txn-action="edit" data-id="${t.id}" data-journal="${t.journalId}" title="Chỉnh sửa"><i data-lucide="pencil"></i></button><button data-txn-action="delete" data-id="${t.id}" data-journal="${t.journalId}" title="Xóa"><i data-lucide="trash-2"></i></button></div></td></tr>`; }).join('') || '<tr><td colspan="6" class="api-empty">Không có giao dịch phù hợp.</td></tr>';
    const income=filtered.filter(t=>t.type==='deposit'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0), expense=filtered.filter(t=>t.type==='withdrawal'&&!isDebtMovement(t)).reduce((s,t)=>s+Number(t.amount),0);
    renderTransactionSummary(filtered,income,expense,investAccount);renderInvestNote(investAccount);
    $('#txnCount').textContent=String(filtered.length);$('#txnPageRange').textContent=filtered.length?`${start+1} - ${Math.min(start+state.txnPageSize,filtered.length)}`:'0 - 0';['txnFirstPage','txnPrevPage'].forEach(id=>$('#'+id).disabled=state.txnPage===1);['txnNextPage','txnLastPage'].forEach(id=>$('#'+id).disabled=state.txnPage===pages);
    const recent=$('.txn-card .txn-list');
    if(recent)recent.innerHTML=state.monthTxns.filter(t=>!(t.tags||[]).includes('finwealth-provision')).slice(0,5).map(t=>`<div class="txn-row"><div class="txn-icon tone-${transactionIconMeta(t).tone}">${iconTag(transactionIconMeta(t))}</div><div class="txn-info"><span class="txn-name">${originBadge(t)}${esc(t.description)}</span><span class="txn-date">${new Date(t.date).toLocaleDateString('vi-VN')}</span></div><span class="txn-amount ${t.type==='deposit'?'pos':'neg'}">${t.type==='deposit'?'+':'-'}${money(t.amount)}</span></div>`).join('');
    if(state.focusTxnId){const row=$(`#txnTableBody [data-txn-row="${state.focusTxnId}"]`);if(row){row.classList.add('txn-row-focus');row.scrollIntoView({block:'center'})}}
    drawChart();
  }
  function drawChart(){
    const canvas=$('#incomeExpenseChart'); if(!canvas||typeof Chart==='undefined')return;
    const rows=state.cashflow.slice(-state.chartMonths), labels=rows.map(row=>{const [year,month]=row.month.split('-');return `T${Number(month)}/${year.slice(2)}`}), income=rows.map(row=>row.income), expense=rows.map(row=>row.expense);
    if(state.chart)state.chart.destroy(); state.chart=new Chart(canvas,{type:'bar',data:{labels,datasets:[{label:'Thu nhập',data:income,backgroundColor:'rgba(16,185,129,.75)',borderRadius:3},{label:'Chi tiêu',data:expense,backgroundColor:'rgba(239,68,68,.7)',borderRadius:3}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'top',labels:{boxWidth:12,font:{size:11}}},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${money(c.raw)}`}}},scales:{x:{grid:{display:false}},y:moneyAxis([...income,...expense])}}});
  }
  const DEBT_GROUPS=[[1,'Nhóm 1 · Thu hồi được','#10b981'],[2,'Nhóm 2 · Khó thu hồi','#f59e0b'],[3,'Nhóm 3 · Rất khó thu hồi','#ef4444'],[5,'Nhóm 5 · Không thể thu hồi','#7f1d1d']];
  const isUnrecoverable=account=>account.override===5||account.level===5;
  const isOpenDebt=account=>account.balance>0.5;
  const debtMoney=value=>`${(value/1e6).toLocaleString('vi-VN',{maximumFractionDigits:value>=1e8?0:1})}tr`;
  function renderDebts() {
    if(!state.debtReport)return;
    const lending=state.debtReport.lending,policy=lending.policy,maxOpen=Math.max(1,...lending.rows.filter(isOpenDebt).map(account=>account.balance));
    // Ô chọn nhóm: mặc định tự động theo tuổi nợ (hiện nhóm xấu nhất của khách nợ); chọn nhóm cụ thể là ghi đè thủ công từ hôm nay.
    const levelSelect=account=>`<select class="debt-level level-${account.override||account.level}" data-debt-level="${account.id}" aria-label="Nhóm thu hồi của ${esc(account.name)}" title="Mặc định Tự động theo tuổi nợ; chọn một nhóm để ghi đè thủ công từ hôm nay"><option value="auto"${account.override?'':' selected'}>Tự động · Nhóm ${account.autoLevel||account.level}</option>${DEBT_GROUPS.map(([value,label])=>`<option value="${value}"${account.override===value?' selected':''}>${label} (thủ công)</option>`).join('')}</select>`;
    // Thanh xếp chồng theo nhóm: độ dài tỷ lệ với dư nợ của khách so với khách nợ nhiều nhất, màu theo nhóm. Khoản đã tất toán không có nhóm.
    const stackBar=account=>`<span class="debt-stackbar" style="width:${Math.max(6,account.balance/maxOpen*100)}%">${DEBT_GROUPS.filter(([value])=>account.groups[value]>0.5).map(([value,label,color])=>`<i style="flex:${account.groups[value]};background:${color}" title="${label}: ${money(account.groups[value])}"></i>`).join('')}</span>`;
    const groupPills=account=>[1,2,3,5].filter(value=>account.groups[value]>0.5).map(value=>`<span class="debt-group-pill level-${value}">Nhóm ${value}: ${money(account.groups[value])}</span>`).join('');
    const debtRow=(key,action,label,account)=>{const open=isOpenDebt(account),lend=key==='lending';return `<div class="debt-row"><button class="debt-account-link" data-debt-history="${account.id}" title="Xem lịch sử ${esc(account.name)}"><div class="debt-avatar ${lend?'bg-purple':'bg-orange'}">${esc(account.name.slice(0,2).toUpperCase())}</div><div class="debt-info"><span class="debt-name">${esc(account.name)}</span><span class="debt-row-meta">${account.settled?`${lend?'Đã thu':'Đã trả'} ${money(account.settled)}`:'Chưa có khoản tất toán trong kỳ'}${lend&&open&&account.oldest?` · cho vay từ ${formatDay(account.oldest)}`:''}</span>${lend&&open?`${stackBar(account)}<span class="debt-group-pills">${groupPills(account)}</span>`:''}</div></button>${lend&&open?levelSelect(account):''}${open?`<span class="debt-amount ${lend?'pos':'neg'}">${money(account.balance)}${lend&&account.provision>0?`<small>Dự phòng ${money(account.provision)}</small>`:''}</span><button class="debt-quick-action" data-debt-action="${action}" data-id="${account.id}"><i data-lucide="${lend?'hand-coins':'circle-dollar-sign'}"></i>${label}</button>`:'<span class="debt-amount muted">Đã tất toán</span>'}</div>`};
    // Khách nợ đã về 0 không còn nhóm: gộp vào mục "Đã thu xong/Đã trả xong" thu gọn, chỉ để xem lại lịch sử.
    const renderSection=(key,action,label)=>{
      const data=state.debtReport[key],prefix=key==='lending'?'lending':'owing',allOpen=data.rows.filter(isOpenDebt),bad=key==='lending'?allOpen.filter(isUnrecoverable):[],open=allOpen.filter(account=>!bad.includes(account)),done=data.rows.filter(account=>!isOpenDebt(account));
      $('#'+prefix+'Outstanding').textContent=money(data.outstanding);$('#'+prefix+'Settled').textContent=money(data.settled);$('#'+prefix+'Total').textContent=money(data.total);$('#'+prefix+'Tracked').textContent=`(${money(data.outstanding)})`;$('#'+prefix+'Progress').style.width=`${data.progress}%`;
      $('#'+prefix+'DebtList').innerHTML=open.map(account=>debtRow(key,action,label,account)).join('')||`<div class="api-empty">Không có khoản ${key==='lending'?'cần thu':'cần trả'} đang mở.</div>`;
      if(key==='lending'){$('#lendingBadBox').hidden=!bad.length;$('#lendingBadCount').textContent=`(${bad.length} · ${money(bad.reduce((sum,account)=>sum+account.balance,0))})`;$('#lendingBadList').innerHTML=bad.map(account=>debtRow(key,action,label,account)).join('')}
      $('#'+prefix+'DoneBox').hidden=!done.length;$('#'+prefix+'DoneCount').textContent=`(${done.length})`;$('#'+prefix+'DoneList').innerHTML=done.map(account=>debtRow(key,action,label,account)).join('');
    };
    renderSection('lending','collect','Thu nợ');renderSection('owing','repay','Trả nợ');
    renderLendingVisuals(lending,policy);
    attachStaticTips();lucide.createIcons();
  }
  // Biểu đồ cho vay: cơ cấu theo nhóm (nhóm không còn số dư thì ẩn), diễn biến 12 tháng và thanh từ phải thu gốc đến giá trị thuần.
  function renderLendingVisuals(lending,policy){
    state.debtCharts=state.debtCharts||{};for(const chart of Object.values(state.debtCharts))chart?.destroy();state.debtCharts={};
    const gross=lending.outstanding,visible=gross>0.5||lending.booked>0.5;
    $('#lendingVisuals').hidden=!visible;$('#lendingProvision').hidden=!visible;
    if(!visible)return;
    const ranges={1:`đến ${policy.level2Months} tháng`,2:`${policy.level2Months}–${policy.level3Months} tháng`,3:`trên ${policy.level3Months} tháng`,5:'chọn thủ công'},groups=DEBT_GROUPS.filter(([value])=>lending.byLevel[value]>0.5);
    $('#lendingDonutCenter').innerHTML=`<span>Phải thu gốc</span><strong>${money(gross)}</strong>`;
    $('#lendingLegend').innerHTML=groups.map(([value,label,color])=>`<div class="debt-legend-row"><i style="background:${color}"></i><div><b>${label}${tip('debt.group'+value)}</b><small><strong>${money(lending.byLevel[value])}</strong> · ${pctText(lending.byLevel[value]/gross,1)}</small><small>${ranges[value]} · dự phòng ${pctText(policy.rates[value]||0,0)}</small></div></div>`).join('');
    // Dự phòng: gốc = giá trị thuần + dự phòng đã ghi; phần cần lập thêm (nếu có) vẽ gạch chéo.
    const net=gross-lending.booked,pending=Math.max(0,lending.provision-lending.booked),booked=Math.min(Math.max(0,lending.booked),gross),pendingShown=Math.min(pending,Math.max(0,gross-booked)),netShown=Math.max(0,gross-booked-pendingShown),gap=lending.provision-lending.booked;
    const seg=(cls,value,label)=>value>0.5?`<i class="${cls}" style="flex:${value}" title="${label}: ${money(value)}"></i>`:'';
    $('#lendingProvision').innerHTML=`<div class="report-card-heading"><div><h3>Từ phải thu gốc đến giá trị thuần${tip('debt.waterfall')}</h3><p>Dự phòng làm giảm giá trị tính vào tài sản, khoản nợ vẫn còn và vẫn đòi</p></div></div>`
      +`<div class="debt-waterfall">${seg('net',netShown,'Giá trị thuần')}${seg('booked',booked,'Dự phòng đã ghi sổ')}${seg('pending',pendingShown,'Cần lập thêm')}</div>`
      +`<div class="debt-provision-grid"><div><span>Phải thu gốc${tip('debt.gross')}</span><strong>${money(gross)}</strong></div><div><span>Dự phòng cần lập${tip('debt.required')}</span><strong>${money(lending.provision)}</strong></div><div><span>Dự phòng đã ghi sổ${tip('debt.booked')}</span><strong class="neg">${money(lending.booked)}</strong></div><div><span>Giá trị thuần (tính vào tài sản)${tip('debt.net')}</span><strong class="pos">${money(net)}</strong></div></div>`
      +`<p class="health-note">${policy.enabled?`Tự động ghi bút toán từ tháng ${policy.since}: trích lập khi lần cho vay quá ${policy.level2Months}/${policy.level3Months} tháng, hoàn nhập khi thu được nợ. Trích lập dự phòng không bằng tiền: không trừ tiền ở tài khoản ngân hàng hay ví nào, chỉ ghi nhận ước tính tổn thất bằng bút toán ở tài khoản “Dự phòng phải thu khó đòi” (số dư âm làm giảm tài sản), không tính vào thu/chi.${Math.abs(gap)>1?` Đang lệch ${signedMoney(Math.round(gap))} so với số cần lập, sẽ được cân lại ở lần chạy tới.`:''}`:`Tự động ghi bút toán đang tắt (debtProvision.enabled trong health-config.json).`}</p>`;
    if(typeof Chart==='undefined')return;
    state.debtCharts.donut=new Chart($('#lendingDonut'),{type:'doughnut',data:{labels:groups.map(([,label])=>label),datasets:[{data:groups.map(([value])=>lending.byLevel[value]),backgroundColor:groups.map(([,,color])=>color),borderColor:'#fff',borderWidth:2}]},options:{responsive:true,maintainAspectRatio:false,cutout:'68%',plugins:{legend:{display:false},tooltip:{callbacks:{label:context=>`${money(context.raw)} · ${pctText(context.raw/gross,1)}`}}}}});
    // Diễn biến: chỉ vẽ nhóm từng có số dư trong 12 tháng; đường dự phòng đã ghi sổ cùng trục tiền.
    const trend=lending.trend,used=DEBT_GROUPS.filter(([value])=>trend.some(point=>point.groups[value]>0.5)),labels=trend.map((point,index)=>index===trend.length-1?'Hôm nay':monthLabel(point.date.slice(0,7)));
    state.debtCharts.trend=new Chart($('#lendingTrend'),{type:'bar',data:{labels,datasets:[...used.map(([value,label,color])=>({type:'bar',label,data:trend.map(point=>point.groups[value]),backgroundColor:color,borderRadius:3,stack:'debt',order:2})),{type:'line',label:'Dự phòng đã ghi sổ',data:trend.map(point=>point.booked),borderColor:'#4f46e5',backgroundColor:'#4f46e5',borderWidth:2,pointRadius:3,tension:.2,order:1}]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom',labels:{boxWidth:12,font:{size:11}}},tooltip:{callbacks:{label:context=>`${context.dataset.label}: ${money(context.raw)}`,footer:items=>{const point=trend[items[0]?.dataIndex];return point?`Tổng phải thu ${money(point.groups[1]+point.groups[2]+point.groups[3]+(point.groups[5]||0))}`:''}}}},scales:{x:{stacked:true,grid:{display:false}},y:{stacked:true,ticks:{callback:value=>debtMoney(Number(value))}}}}});
  }
  async function loadDebtReport(force=false){const period=$('#debtPeriod')?.value||'all';$('#lendingDebtList').innerHTML=$('#owingDebtList').innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';try{const result=await api(`/debt-report?period=${period}${force?'&refresh=1':''}`);state.debtReport=result.data;state.debts=[...result.data.lending.rows,...result.data.owing.rows].map(item=>({...item,active:true,type:'liabilities',typeLabel:'liabilities'}));renderTransactionAccountOptions();renderDebts()}catch(error){const message=`<div class="api-empty api-error">${esc(error.message)}</div>`;$('#lendingDebtList').innerHTML=$('#owingDebtList').innerHTML=message;toast(error.message,true)}}
  function generalReportRange(){const period=$('#reportPeriod')?.value||'year',end=new Date(),start=new Date(end);if(period==='all')return {start:'2000-01-01',end:isoDate(end)};if(period==='year')start.setMonth(0,1);else start.setDate(start.getDate()-(Number(period)-1));return {start:isoDate(start),end:isoDate(end)}}
  // Nhóm hạng mục chi (sinh hoạt, đầu tư, khấu hao...) lấy từ /api/health để Báo cáo gom chi tiêu và tính tỷ lệ tiết kiệm giống Sức khỏe tài chính.
  const expenseGroupOf=transaction=>state.health?.categories?.map[transaction.category]||'living';
  const reportGroupLabel=key=>state.health?.categories?.groups.find(group=>group.key===key)?.label||key;
  function reportCategories(transactions,type,groupOf=null){const values=new Map();for(const transaction of transactions){if(transaction.type!==type)continue;const path=transactionCategoryPath(transaction),name=path.category,amount=Number(transaction.amount||0);if(!values.has(name))values.set(name,{amount:0,children:new Map(),groups:new Map()});const item=values.get(name);item.amount+=amount;if(groupOf){const group=groupOf(transaction);item.groups.set(group,(item.groups.get(group)||0)+amount)}if(path.subcategory)item.children.set(path.subcategory,(item.children.get(path.subcategory)||0)+amount)}return [...values].map(([name,item])=>({name,amount:item.amount,group:[...item.groups].sort((a,b)=>b[1]-a[1])[0]?.[0]||null,children:[...item.children].map(([child,amount])=>({name:child,amount})).sort((a,b)=>b.amount-a.amount)})).sort((a,b)=>b.amount-a.amount)}
  function renderCategoryRanking(id,totalId,rows,type){const total=rows.reduce((sum,item)=>sum+item.amount,0),container=$('#'+id);$('#'+totalId).textContent=money(total);container.innerHTML=rows.map((item,index)=>{const percent=total?item.amount/total*100:0,children=item.children.map(child=>`<div class="report-subcategory-row"><span>${esc(child.name)}</span><span>${money(child.amount)}</span><span>${item.amount?(child.amount/item.amount*100).toLocaleString('vi-VN',{maximumFractionDigits:1}):0}%</span></div>`).join('');return `<div class="report-category-group"><div class="report-category-row ${type}"><div class="report-category-name"><span class="report-category-rank">${index+1}</span><span>${esc(item.name)}</span>${item.group&&item.group!=='living'?`<em class="report-group-badge">${esc(reportGroupLabel(item.group))}</em>`:''}</div><div class="report-category-bar"><span style="width:${percent}%"></span></div><span class="report-category-amount">${money(item.amount)}</span><span class="report-category-percent">${percent.toLocaleString('vi-VN',{maximumFractionDigits:1})}%</span></div>${children?`<div class="report-subcategory-list">${children}</div>`:''}</div>`}).join('')||'<div class="api-empty">Chưa có dữ liệu trong khoảng thời gian này.</div>'}
  async function openReportHistory(category,subcategory=''){const period=$('#reportPeriod').value;$('#txnSearch').value='';$('#txnAccountFilter').value='';$('#txnPeriod').value=period;$('#txnTypeFilter').value='withdrawal';$('#txnCategoryFilter').dataset.pending=transactionCategoryValue(category,subcategory);state.loadedAt.transactions=Date.now();$('#nav-transactions').click();await loadHistory();syncTransactionHash()}
  // Các báo cáo dùng bộ lọc thời gian (thu chi, chi tiêu, thu nhập) tính từ cùng một danh sách giao dịch.
  function renderPeriodReports(allTransactions){
    const transactions=allTransactions.filter(item=>!isDebtMovement(item)),income=transactions.filter(item=>item.type==='deposit'),expense=transactions.filter(item=>item.type==='withdrawal'),total=items=>items.reduce((sum,item)=>sum+Number(item.amount||0),0),incomeTotal=total(income),expenseTotal=total(expense);
    const exempt=new Set(state.health?.categories?.exempt||[]),exemptTotal=total(expense.filter(item=>exempt.has(expenseGroupOf(item)))),rate=incomeTotal>0?(incomeTotal-expenseTotal+exemptTotal)/incomeTotal:null,target=state.health?.flow?.target;
    $('#reportIncome').textContent=money(incomeTotal);$('#reportIncomeNote').textContent=`${income.length} giao dịch thu tiền`;$('#reportExpense').textContent=money(expenseTotal);$('#reportExpenseNote').textContent=`${expense.length} giao dịch chi tiền`;$('#reportNet').textContent=signedMoney(incomeTotal-expenseTotal);$('#reportNet').className=incomeTotal-expenseTotal<0?'neg':'pos';
    $('#reportSavingsRate').textContent=rate===null?'—':rate<-1?'< −100%':pctText(rate);$('#reportSavingsRate').className=rate===null||!target?'':rate>=target/100?'pos':'neg';$('#reportSavingsNote').textContent=rate===null?'Không có thu nhập trong kỳ':`${target?`Mốc ${target}%`:'Thu trừ chi, chia thu'}${exemptTotal>0?` · không trừ ${money(exemptTotal)} nhóm ${(state.health?.flow?.exemptLabels||[]).join('/')}`:''}`;
    const expenseCategories=reportCategories(transactions,'withdrawal',expenseGroupOf),incomeCategories=reportCategories(transactions,'deposit');
    renderCategoryRanking('reportExpenseCategories','reportExpenseCategoryTotal',expenseCategories,'expense');renderCategoryRanking('reportIncomeCategories','reportIncomeCategoryTotal',incomeCategories,'income');
    const groupTotals=new Map();for(const item of expense){const group=expenseGroupOf(item);groupTotals.set(group,(groupTotals.get(group)||0)+Number(item.amount||0))}
    const groups=(state.health?.categories?.groups||[{key:'living',label:'Chi phí sinh hoạt'}]).map(group=>({...group,amount:groupTotals.get(group.key)||0})).filter(group=>group.amount>0);
    $('#reportExpenseGroupTotal').textContent=money(expenseTotal);
    $('#reportExpenseGroups').innerHTML=groups.map(group=>`<div class="health-composition-row"><span>${esc(group.label)}${exempt.has(group.key)?'<small>không trừ khi tính tỷ lệ tiết kiệm</small>':''}</span><div class="health-bar thin"><span style="width:${expenseTotal?group.amount/expenseTotal*100:0}%"></span></div><strong>${money(group.amount)}</strong><em>${pctText(expenseTotal?group.amount/expenseTotal:null)}</em></div>`).join('')||'<div class="api-empty">Chưa có dữ liệu trong khoảng thời gian này.</div>';
    if(state.reportView!=='expense'||typeof Chart==='undefined')return;
    if(state.reportOverviewChart)state.reportOverviewChart.destroy();
    const top=expenseCategories.slice(0,8),colors=['#4f46e5','#0ea5e9','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#64748b'],rgba=(hex,alpha)=>{const value=parseInt(hex.slice(1),16);return `rgba(${value>>16},${value>>8&255},${value&255},${alpha})`},children=[];
    top.forEach((parent,parentIndex)=>{const childTotal=parent.children.reduce((sum,item)=>sum+item.amount,0);parent.children.forEach((child,childIndex)=>children.push({parent:parent.name,name:child.name,amount:child.amount,color:rgba(colors[parentIndex],Math.max(.5,.88-childIndex*.08))}));const unclassified=Math.max(0,parent.amount-childTotal);if(unclassified>.001)children.push({parent:parent.name,name:'Chưa phân loại',amount:unclassified,color:rgba(colors[parentIndex],.3)})});
    $('#reportNestedLegend').innerHTML=`<div class="report-legend-section"><div class="report-legend-title">Vòng ngoài · Hạng mục cha</div>${top.map((item,index)=>`<button class="report-legend-item" data-report-category-filter="${esc(transactionCategoryValue(item.name))}"><span class="report-legend-dot" style="background:${colors[index]}"></span><span class="report-legend-name">${esc(item.name)}</span><span class="report-legend-amount">${money(item.amount)}</span></button>`).join('')}</div><div class="report-legend-section"><div class="report-legend-title">Vòng trong · Hạng mục con</div>${children.map(item=>`<button class="report-legend-item report-legend-child" data-report-category-filter="${esc(transactionCategoryValue(item.parent,item.name==='Chưa phân loại'?'':item.name))}"><span class="report-legend-dot" style="background:${item.color}"></span><span class="report-legend-name">${esc(item.parent)} › ${esc(item.name)}</span><span class="report-legend-amount">${money(item.amount)}</span></button>`).join('')}</div>`;
    state.reportOverviewChart=new Chart($('#reportOverviewChart'),{
      type:'doughnut',
      data:{labels:[],datasets:[
        {label:'Hạng mục cha',data:top.map(item=>item.amount),backgroundColor:colors.slice(0,top.length),borderColor:'#fff',borderWidth:2,weight:.9},
        {label:'Hạng mục con',data:children.map(item=>item.amount),backgroundColor:children.map(item=>item.color),borderColor:'#fff',borderWidth:1,weight:1.1}
      ]},
      options:{
        responsive:true,maintainAspectRatio:false,cutout:'34%',
        onClick:(_,elements)=>{const element=elements[0];if(!element)return;if(element.datasetIndex===0){const parent=top[element.index];if(parent)openReportHistory(parent.name)}else{const child=children[element.index];if(child)openReportHistory(child.parent,child.name==='Chưa phân loại'?'':child.name)}},
        onHover:(event,elements)=>{if(event.native?.target)event.native.target.style.cursor=elements.length?'pointer':'default'},
        plugins:{
          legend:{display:false},
          tooltip:{callbacks:{title:items=>{const context=items[0];if(!context)return '';const item=context.datasetIndex===0?top[context.dataIndex]:children[context.dataIndex];return context.datasetIndex===0?item.name:`${item.parent} › ${item.name}`},label:context=>money(context.raw)}}
        }
      }
    });
  }
  // Báo cáo con (tổng quan sức khỏe tài chính nằm ở Trang chủ, mỗi thẻ ở đó mở một báo cáo con). period: dùng bộ lọc thời gian; health: cần số liệu /api/health.
  const REPORT_VIEWS={
    cashflow:{title:'Thu chi & tiết kiệm',desc:'Tổng thu, chi, dòng tiền và tỷ lệ tiết kiệm · đã bỏ giao dịch vay/nợ',health:true,period:true},
    expense:{title:'Chi tiêu theo hạng mục',desc:'Theo nhóm và theo hạng mục cha – con · bấm để xem ghi chép',health:true,period:true},
    income:{title:'Thu nhập theo hạng mục',desc:'Xếp hạng theo tổng số tiền đã thu · đã bỏ giao dịch vay/nợ',period:true},
    budget:{title:'Ngân sách',desc:'Theo dõi ngân sách của nhóm (chỉ xem) · thiết lập ở Cài đặt › Ngân sách nhóm'},
    runway:{title:'Số tháng sống được',desc:'Tài sản đủ trang trải bao nhiêu tháng chi phí sinh hoạt',health:true},
    networth:{title:'Tài sản ròng',desc:'Diễn biến 12 tháng và cơ cấu tài sản hiện tại',health:true},
    debt:{title:'Nợ & cho vay',desc:'Chỉ số nợ, các khoản cho vay và đi vay',health:true},
    investments:{title:'Hiệu quả đầu tư',desc:'Lợi suất từng kênh · mua bán và hạch toán ở Tài khoản › Đầu tư',health:true},
    capital:{title:'Góp vốn',desc:'Ai đã góp bao nhiêu vào tài sản chung · theo tháng, theo tài sản và từng khoản',period:true,custom:true},
    insurance:{title:'Chi phí bảo hiểm',desc:'Tiền đã đóng, chi phí công ty bảo hiểm đã trừ và số dư từng hợp đồng · không tính vào tài sản'}
  };
  const LEGACY_REPORT_VIEWS={overview:'cashflow'};
  async function ensureHealth(){if(state.health&&Date.now()-(state.loadedAt.health||0)<60_000)return state.health;const result=await api('/health');state.health=result.data;state.loadedAt.health=Date.now();return state.health}
  // Thẻ sức khỏe tài chính ở Trang chủ: tải riêng, không chặn phần tài khoản/giao dịch hiện ra trước.
  function renderGroupBreakdown(data){
    const box=$('#groupBreakdown');if(!box)return;
    if(!data){box.hidden=true;box.innerHTML='';return}
    const people=data.people,cell=value=>value?money(value):'<span class="muted">—</span>';
    const rows=people.map(person=>`<tr><td><span class="member-chip" data-member="${esc(person.label)}">${esc(person.label)}</span></td><td class="num-col">${money(person.own)}</td><td class="num-col">${money(person.contributed)}</td><td class="num-col"><b>${money(person.own+person.contributed)}</b></td></tr>`).join('');
    const accounts=data.accounts.map(account=>`<tr><td>${esc(account.name)}</td>${people.map(person=>`<td class="num-col">${cell(account.contributors[person.label])}</td>`).join('')}<td class="num-col">${cell(account.other)}</td><td class="num-col"><b>${money(account.balance)}</b></td></tr>`).join('');
    box.innerHTML=`<div class="health-section-head"><h2>Thành phần theo thành viên</h2><p>Phần của từng người: tài sản riêng ở hồ sơ cá nhân và phần đã góp vào tài sản chung</p></div>
      <div class="settings-card"><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Thành viên</th><th class="num-col">Tài sản riêng</th><th class="num-col">Đã góp vào tài sản chung</th><th class="num-col">Tổng</th></tr></thead><tbody>${rows}<tr><td>Chưa rõ nguồn (trong tài sản chung)</td><td class="num-col"><span class="muted">—</span></td><td class="num-col">${money(data.unattributed)}</td><td class="num-col"><b>${money(data.unattributed)}</b></td></tr></tbody><tfoot><tr><td><b>Cả nhà</b></td><td></td><td></td><td class="num-col"><b>${money(data.total)}</b></td></tr></tfoot></table></div>
      <details class="group-breakdown-detail"><summary>Tài sản chung: ai góp bao nhiêu vào từng tài sản/quỹ</summary><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Tài sản / quỹ</th>${people.map(person=>`<th class="num-col">${esc(person.label)} góp</th>`).join('')}<th class="num-col">Chưa rõ nguồn</th><th class="num-col">Số dư</th></tr></thead><tbody>${accounts}</tbody></table></div><p class="settings-note">"Chưa rõ nguồn" gồm số dư mở đầu, tiền mừng, lãi, tiền chuyển giữa các quỹ hoặc khoản góp chưa ghi rõ người góp. Rút tiền khỏi quỹ cũng làm số này nhỏ lại.</p></details></div>`;
    box.hidden=false;
  }
  async function loadGroupBreakdown(){
    const current=state.profiles.find(item=>item.id===state.currentProfileId);
    if(!current?.group){renderGroupBreakdown(null);return}
    try{renderGroupBreakdown((await api('/group/breakdown')).data)}catch(error){const box=$('#groupBreakdown');box.hidden=false;box.innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`}
  }
  async function loadHomeHealth(){
    loadCardAlerts();
    loadGroupBreakdown();
    try{renderHealthOverview(await ensureHealth());lucide.createIcons()}
    catch(error){$('#healthOverview').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`}
  }
  async function ensurePeriodTransactions(){const period=$('#reportPeriod')?.value||'year';await ensureCategoryTaxonomy();if(!state.reportCache[period]){const range=generalReportRange(),result=await api(`/transactions?start=${range.start}&end=${range.end}`);state.reportCache[period]=result.data}return state.reportCache[period]}
  // Báo cáo Góp vốn (hồ sơ gia đình / Cả nhà): dữ liệu từ /api/capital-report theo bộ lọc thời gian của Báo cáo.
  async function loadCapitalReport(){const range=generalReportRange();state.capitalReport=null;try{state.capitalReport=(await api(`/capital-report?start=${range.start}&end=${range.end}`)).data}catch(error){state.capitalReport={error:error.message}}}
  function renderCapitalReport(){
    const box=$('#capitalReport'),data=state.capitalReport;if(!box)return;
    if(!data){box.innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';return}
    if(data.error){box.innerHTML=`<div class="api-empty api-error">${esc(data.error)}</div>`;return}
    const people=data.people,chip=who=>`<span class="member-chip" data-member="${esc(who)}">${esc(who)}</span>`,cell=value=>value?money(value):'<span class="muted">—</span>',periodSum=Object.values(data.totalPeriod).reduce((a,b)=>a+b,0),allSum=Object.values(data.totalAll).reduce((a,b)=>a+b,0);
    if(!people.length){box.innerHTML='<div class="api-empty">Chưa có khoản Góp vốn nào. Dùng nút Góp vốn ở hồ sơ cá nhân của Boss hoặc Madam.</div>';return}
    const tiles=`<div class="report-metric-grid">${[investMetric('Đã góp trong kỳ',money(periodSum),`${data.entryCount} khoản`),investMetric('Đã góp từ trước đến nay',money(allSum),'Mọi thời gian, không phụ thuộc bộ lọc'),...people.map(who=>investMetric(`${chip(who)} trong kỳ`,money(data.totalPeriod[who]||0),`Từ trước đến nay ${money(data.totalAll[who]||0)}`))].join('')}</div>`;
    const accountRows=data.accounts.map(account=>`<tr><td>${esc(account.name)}</td>${people.map(who=>`<td class="num-col">${cell(account.contributors[who])}</td>`).join('')}<td class="num-col">${cell(account.other)}</td><td class="num-col"><b>${money(account.balance)}</b></td></tr>`).join('');
    const accountTable=`<div class="report-chart-card"><div class="report-card-heading"><div><h3>Theo tài sản / quỹ</h3><p>Phần của từng người trong số dư hiện tại. "Chưa rõ nguồn" gồm số dư mở đầu, tiền mừng, lãi hoặc khoản góp chưa ghi rõ người góp.</p></div></div><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Tài sản / quỹ</th>${people.map(who=>`<th class="num-col">${esc(who)} góp</th>`).join('')}<th class="num-col">Chưa rõ nguồn</th><th class="num-col">Số dư</th></tr></thead><tbody>${accountRows}</tbody></table></div></div>`;
    const entryRows=data.entries.map(entry=>`<tr><td>${formatDay(entry.date)}</td><td>${chip(entry.who)}</td><td>${esc(entry.toAccount)}${entry.passThrough?' <small class="muted">(ví chuyển tiếp vào các quỹ)</small>':''}</td><td>${esc(entry.description)}</td><td class="num-col"><b>${money(entry.amount)}</b></td></tr>`).join('');
    const entryTable=`<div class="report-chart-card"><div class="report-card-heading"><div><h3>Từng khoản góp trong kỳ</h3><p>${data.entryCount?`${data.entryCount} khoản${data.entryCount>data.entries.length?`, hiện ${data.entries.length} khoản mới nhất`:''}`:'Không có khoản góp nào trong kỳ đã chọn'}</p></div></div>${data.entryCount?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày</th><th>Người góp</th><th>Vào</th><th>Nội dung</th><th class="num-col">Số tiền</th></tr></thead><tbody>${entryRows}</tbody></table></div>`:''}</div>`;
    box.innerHTML=`${tiles}<div class="report-chart-card"><div class="report-card-heading"><div><h3>Góp vốn theo tháng</h3><p>Cột chồng theo người góp, trong kỳ đã chọn</p></div></div><div class="report-chart-box cashflow"><canvas id="capitalChart"></canvas></div></div>${accountTable}${entryTable}`;
    if(typeof Chart==='undefined'||!data.monthly.length)return;
    state.capitalChart?.destroy();
    const colors={Boss:'rgba(37,99,235,.8)',Madam:'rgba(219,39,119,.75)'},fallback=['rgba(16,163,127,.75)','rgba(245,158,11,.75)','rgba(100,116,139,.7)'];
    state.capitalChart=new Chart($('#capitalChart'),{type:'bar',data:{labels:data.monthly.map(row=>monthLabel(row.month)),datasets:people.map((who,index)=>({label:who,data:data.monthly.map(row=>row.byPerson[who]||0),backgroundColor:colors[who]||fallback[index%fallback.length],borderRadius:4}))},options:{responsive:true,maintainAspectRatio:false,scales:{x:{stacked:true,grid:{display:false}},y:{stacked:true,ticks:{callback:value=>`${numberText(value/1e6,0)}tr`}}},plugins:{tooltip:{callbacks:{label:context=>`${context.dataset.label}: ${money(context.raw)}`}}}}});
  }
  function renderReportView(){
    const view=state.reportView,config=REPORT_VIEWS[view],health=state.health;
    if(view==='insurance'){renderInsuranceReport();return}
    if(view==='capital'){renderCapitalReport();return}
    if(config.period&&!config.custom)renderPeriodReports(state.reportCache[$('#reportPeriod')?.value||'year']||[]);
    if(!config.health||!health)return;
    if(view==='cashflow')renderFlowCharts(health);else if(view==='runway')renderHealthRunway(health);else if(view==='networth')renderNetWorth(health);else if(view==='debt')renderDebtSummary(health);else if(view==='investments')renderHealthInvestments(health);
  }
  async function loadReportView(force=false){
    const view=state.reportView,config=REPORT_VIEWS[view];if(view==='budget')return loadBudgets();
    const results=await Promise.allSettled([config.health&&ensureHealth(),config.period&&!config.custom&&ensurePeriodTransactions(),view==='capital'&&loadCapitalReport(),view==='debt'&&loadDebtReport(force),view==='insurance'&&loadInsuranceData()]),failed=results.find(result=>result.status==='rejected');
    if(failed)toast(`Không tải được báo cáo: ${failed.reason?.message||failed.reason}`,true);
    if(view===state.reportView){renderReportView();lucide.createIcons()}
  }
  async function openReportView(view=state.reportView){
    if(view==='health'){$('#nav-dashboard').click();return}
    view=LEGACY_REPORT_VIEWS[view]||view;state.reportView=REPORT_VIEWS[view]?view:'cashflow';const config=REPORT_VIEWS[state.reportView];
    $$('[data-report-panel]').forEach(panel=>panel.classList.toggle('active',panel.dataset.reportPanel===state.reportView));$$('[data-report-view]').forEach(item=>item.classList.toggle('active',item.dataset.reportView===state.reportView));$('#reportMenuGroup').classList.add('open');
    $('#reportViewTitle').textContent=config.title;$('#reportViewDesc').textContent=config.desc;$('.report-period-filter').hidden=!config.period;history.replaceState(null,'',`#reports-${state.reportView}`);
    await loadReportView();lucide.createIcons();
  }
  async function reloadCurrentReport(){delete state.reportCache[$('#reportPeriod')?.value||'year'];state.loadedAt.health=0;return loadReportView(true)}
  async function reloadActivePanels(){if(isInvestTab())await loadInvest();if(isCardsTab())await loadCards();if(isInsuranceTab())await loadInsurance();if($('#page-bills').classList.contains('active'))await loadBills();if($('#page-reports').classList.contains('active'))await reloadCurrentReport()}
  async function refreshCurrentReport(){const button=$('#refreshReport');button.disabled=true;button.classList.add('loading');try{await api('/refresh',{method:'POST'});invalidateLoaded();await reloadCurrentReport();toast('Đã làm mới dữ liệu báo cáo.')}catch(error){toast(error.message,true)}finally{button.disabled=false;button.classList.remove('loading')}}
  function historyRange(){const period=$('#txnPeriod')?.value||'30',end=new Date(),start=new Date(end);if(period==='all')return {start:'2000-01-01',end:isoDate(end)};if(period==='month')start.setDate(1);else if(period==='year')start.setMonth(0,1);else start.setDate(start.getDate()-(Number(period)-1));return {start:isoDate(start),end:isoDate(end)}}
  async function loadHistory(){try{const range=txnRange(),accountId=$('#txnAccountFilter').value,[result]=await Promise.all([api(`/transactions?start=${range.start}&end=${range.end}${accountId?`&accountId=${accountId}`:''}`),ensureCategoryTaxonomy()]);state.txns=result.data;state.txnPage=1;state.loadedAt.transactions=Date.now();renderTransactions();lucide.createIcons()}catch(e){toast(e.message,true)}}
  // Từ tab Đầu tư: mở Ghi chép thu chi, lọc theo tài khoản, lật đúng trang và tô sáng giao dịch đó.
  async function openTransactionInHistory(transactionId,accountId){
    state.focusTxnId=String(transactionId);clearTimeout(state.focusTimer);state.focusTimer=setTimeout(()=>{state.focusTxnId=null;$$('.txn-row-focus').forEach(row=>row.classList.remove('txn-row-focus'))},5000);
    renderTransactionAccountOptions();
    $('#txnSearch').value='';state.searchResults=null;state.searchMeta=null;$('#txnTypeFilter').value='';$('#txnCategoryFilter').value='';delete $('#txnCategoryFilter').dataset.pending;
    $('#txnAccountFilter').value=String(accountId);$('#txnPeriod').value='all';
    $('#nav-transactions').click();await loadHistory();syncTransactionHash();
  }
  // ===== Thẻ tín dụng: tab riêng trong Tài khoản. Cấu hình nằm trong ghi chú tài khoản Firefly, mọi số liệu do server tính từ giao dịch. =====
  const isCardsTab=()=>$('#page-wallet').classList.contains('active')&&$('#wc-cards').classList.contains('active');
  function openCardsTab(){$('#nav-wallet').click();$('.w-tab[data-wtarget="cards"]').click()}
  const CARD_STATUS={clear:['good','Không có dư nợ sao kê'],paid:['good','Đã thanh toán'],due:['warn','Chờ thanh toán'],overdue:['bad','Quá hạn']};
  const CARD_ENTRY_LABELS={annualFee:'Phí thường niên',penalty:'Lãi / phí phạt trả chậm',otherFee:'Phí khác',reward:'Hoàn tiền',feeRefund:'Hoàn phí'};
  const cardMetric=(label,html,note='')=>`<div class="card-metric"><span>${label}</span><b>${html}</b>${note?`<small>${note}</small>`:''}</div>`;
  const cardBar=(ratio,tone='')=>`<div class="health-bar thin card-bar ${tone}"><span style="width:${(Math.max(0,Math.min(1,ratio))*100).toFixed(1)}%"></span></div>`;
  const cardDays=count=>count===0?'hôm nay':`${count} ngày`;
  const cardPoints=value=>`${numberText(value,0)} điểm`;
  const cardRewardText=(cycle,mode)=>mode==='points'?`${cardPoints(cycle.reward)}${cycle.value?` ≈ ${money(cycle.value)}`:''}`:money(cycle.reward);
  const cardSources=()=>state.assets.filter(item=>item.active&&isLiquidAccount(item)&&item.group!=='card');
  const cardTxnRows=(list,empty)=>list.length?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày</th><th>Loại</th><th>Diễn giải</th><th class="num-col">Số tiền</th></tr></thead><tbody>${list.map(entry=>`<tr class="invest-row-link" data-card-action="open-txn" data-txn="${entry.id}" data-id="${entry.cardId}" title="Xem trong Ghi chép thu chi"><td>${formatDay(entry.date)}</td><td>${CARD_ENTRY_LABELS[entry.kind]}</td><td>${esc(entry.description)}</td><td class="num-col"><span class="${['reward','feeRefund'].includes(entry.kind)?'pos':'neg'}">${['reward','feeRefund'].includes(entry.kind)?'+':'−'}${money(entry.amount)}</span></td></tr>`).join('')}</tbody></table></div>`:`<div class="api-empty">${empty}</div>`;
  const cardMenu=card=>`<div class="account-action-menu invest-menu"><button type="button" class="account-menu-trigger" data-card-menu title="Tùy chọn"><i data-lucide="more-vertical"></i></button><div class="account-menu-popover"><button type="button" data-card-action="edit" data-id="${card.id}"><i data-lucide="sliders-horizontal"></i>${card.configured?'Chỉnh sửa thông tin thẻ':'Thiết lập thẻ'}</button><button type="button" data-card-action="history" data-id="${card.id}"><i data-lucide="list"></i>Xem giao dịch</button><button type="button" data-card-action="account" data-id="${card.id}"><i data-lucide="pencil"></i>Đổi tên / tắt thẻ</button>${card.configured?`<button type="button" class="danger" data-card-action="unset" data-id="${card.id}" data-name="${esc(card.name)}"><i data-lucide="undo-2"></i>Gỡ thiết lập</button>`:''}</div></div>`;
  function cardPaymentSection(card){
    const st=card.statement,[tone,label]=CARD_STATUS[st.status],cycle=card.cycle;
    const when=st.status==='overdue'?` · quá ${cardDays(st.daysLate)}`:st.status==='due'?` · ${st.daysLeft?`còn ${cardDays(st.daysLeft)}`:'đến hạn hôm nay'}`:'';
    const limit=card.limit>0?`<div class="card-limit">${cardBar((card.limitShared?card.limitShared.debt:card.debt)/card.limit,card.utilization>=80?'bad':card.utilization>=50?'warn':'')}<small>Đang nợ ${money(card.debt)}${card.limitShared?` (cả nhóm ${esc(card.limitShared.group)}: ${money(card.limitShared.debt)}, dùng chung với ${esc(card.limitShared.with.join(', '))})`:''} / hạn mức ${money(card.limit)} (${numberText(card.utilization,1)}%) · khả dụng ${money(card.available)}</small></div>`:'<p class="health-note">Chưa nhập hạn mức: mở “Chỉnh sửa thông tin thẻ” để theo dõi hạn mức khả dụng.</p>';
    const history=card.statements.map(item=>`<tr><td>${formatDay(item.close)}</td><td>${formatDay(item.due)}</td><td class="num-col">${item.amount>1000?`${money(item.amount)}${item.estimated?' *':''}`:'—'}</td><td class="num-col">${item.amount>1000?money(item.paidByDue):'—'}</td><td>${item.amount<=1000?'—':item.onTime===true?'<span class="pos">Đúng hạn</span>':item.onTime===false?'<span class="neg">Chưa đủ khi đến hạn</span>':'Chờ đến hạn'}</td></tr>`).join('');
    return `<section class="invest-detail-section card-sec"><h3>Kỳ sao kê và thanh toán${tip('card.statement')}</h3>
      <div class="card-statement-head"><span class="health-status ${tone}">${label}${when}</span><small>Chốt ${formatDay(st.close)} · hạn trả ${formatDay(st.due)}</small></div>
      <div class="card-metrics">${cardMetric(st.estimated?'Dư nợ sao kê (ước tính)':'Dư nợ sao kê',money(st.amount))}${cardMetric('Đã trả từ sau sao kê',money(st.paid))}${cardMetric('Còn phải trả',`<span class="${st.remaining?'neg':'pos'}">${money(st.remaining)}</span>`)}${cardMetric('Thanh toán tối thiểu',st.minDue===null?'—':money(st.minDue))}</div>
      ${st.lateFee||st.lateInterest?`<p class="health-note warn">Đã quá hạn nên có thể phát sinh${st.lateFee?` phí chậm thanh toán ≈ ${money(st.lateFee)} (${rateText(card.meta.lateFee.pct)}% × ${money(st.remaining)}${card.meta.lateFee.min?`, tối thiểu ${money(card.meta.lateFee.min)}`:''}${card.meta.lateFee.max?`, tối đa ${money(card.meta.lateFee.max)}`:''})`:''}${st.lateFee&&st.lateInterest?' và':''}${st.lateInterest?` lãi trả chậm ≈ ${money(st.lateInterest)} (${rateText(card.meta.apr)}%/năm × ${st.daysLate} ngày)`:''}. Số thực tế do ngân hàng tính.</p>`:''}
      ${limit}
      <p class="health-note">Kỳ tiếp theo chốt ${formatDay(cycle.nextClose)} (còn ${cardDays(cycle.daysToClose)}), đã chi ${money(cycle.spend)} trong kỳ này.${st.estimated?' Dư nợ sao kê là số ước tính từ sổ; nhập sao kê của ngân hàng để lấy số chính xác.':''}</p>
      ${card.payFrom&&st.remaining>0?`<p class="health-note ${card.payFrom.balance>=st.remaining?'':'warn'}">Trả từ ${esc(card.payFrom.name)}: số dư ${money(card.payFrom.balance)} ${card.payFrom.balance>=st.remaining?'đủ':'chưa đủ'} để trả ${money(st.remaining)}.</p>`:''}
      <div class="invest-actions"><button type="button" class="btn-save" data-card-action="pay" data-id="${card.id}"><i data-lucide="banknote"></i> Thanh toán thẻ</button><button type="button" class="health-link-btn" data-card-action="statement" data-id="${card.id}"><i data-lucide="file-text"></i> Nhập sao kê của ngân hàng</button></div>
      <details class="card-details"><summary>6 kỳ sao kê gần nhất</summary><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày chốt</th><th>Hạn trả</th><th class="num-col">Dư nợ sao kê</th><th class="num-col">Đã trả đến hạn</th><th>Kết quả</th></tr></thead><tbody>${history}</tbody></table></div><p class="health-note">Dấu * là số ước tính từ sổ. “Đúng hạn” nghĩa là tổng tiền chuyển vào thẻ từ sau ngày chốt đến ngày hạn đã đủ dư nợ sao kê.</p></details></section>`;
  }
  function cardFeeSection(card){
    const fee=card.fee,history=cardTxnRows(fee.history.map(entry=>({...entry,cardId:card.id})),'Chưa ghi lần thu phí thường niên nào.');
    const body=fee.configured?`<div class="card-metrics">${cardMetric('Phí mỗi năm',money(fee.amount))}${cardMetric('Ngày thu kế tiếp',formatDay(fee.next),`còn ${cardDays(fee.daysToNext)}`)}${cardMetric('Nếu tính hôm nay',fee.waiveSpend>0?(fee.met?'<span class="pos">Được miễn phí</span>':'<span class="neg">Bị thu phí</span>'):money(fee.amount))}</div>${fee.waiveSpend>0?`<div class="card-limit">${cardBar(fee.spend/fee.waiveSpend,fee.met?'':'warn')}<small>${fee.met?'Đã đủ điều kiện miễn phí':'Chưa đủ điều kiện'}: chi ${money(fee.spend)} / ${money(fee.waiveSpend)} từ ${formatDay(fee.periodStart)}${fee.met?'':` · còn thiếu ${money(fee.need)} (≈ ${money(fee.perMonth)}/tháng đến kỳ thu phí)`}</small></div><p class="health-note">Chi tiêu tính trên mọi khoản chi từ thẻ, chưa loại trừ hạng mục mà ngân hàng không tính vào điều kiện miễn phí.</p>`:''}`:'<p class="health-note">Chưa khai báo phí thường niên: mở “Chỉnh sửa thông tin thẻ” nếu thẻ có thu phí.</p>';
    return `<section class="invest-detail-section card-sec"><h3>Phí thường niên${tip('card.fee')}</h3>${body}<div class="invest-actions"><button type="button" class="btn-save-outline" data-card-action="entry" data-kind="annualFee" data-id="${card.id}"><i data-lucide="receipt"></i> Ghi phí / lãi phạt</button></div><h4 class="card-subhead">Lịch sử thu và hoàn phí thường niên</h4>${history}</section>`;
  }
  function cardRewardSection(card){
    const reward=card.reward,add=`<div class="invest-actions"><button type="button" class="health-link-btn" data-card-action="edit" data-id="${card.id}"><i data-lucide="sliders-horizontal"></i> Khai báo cơ chế</button></div>`;
    if(!reward)return `<section class="invest-detail-section card-sec"><h3>Hoàn tiền / tích điểm${tip('card.reward')}</h3><p class="health-note">Chưa khai báo cơ chế hoàn tiền hoặc tích điểm. Khai báo tỷ lệ theo hạng mục và mức tối đa mỗi kỳ để biết thẻ đang cho bao nhiêu.</p>${add}</section>`;
    const points=reward.mode==='points',current=reward.current,estimate=reward.points,last=reward.previous,unitText=value=>points?cardPoints(value):money(value);
    const metrics=[points?cardMetric('Điểm ước tính hiện có'+tip('card.points'),estimate?numberText(estimate.balance,0):'—',estimate?`${estimate.value?`≈ ${money(estimate.value)}`:`ngân hàng báo ${numberText(estimate.reported,0)} ngày ${formatDay(estimate.asOf)}`}${estimate.expiring?` · <span class="neg">${numberText(estimate.expiring,0)} điểm sắp hết hạn</span>`:''}`:'Chưa nhập số điểm'):'',cardMetric(points?'Đang tích kỳ này':'Hoàn tiền kỳ này (ước tính)',current.eligible?(points?`+${cardPoints(current.reward)}`:money(current.reward)):'<span class="neg">Chưa đủ điều kiện</span>',`đến ${formatDay(current.close)}${points&&current.value?` · ≈ ${money(current.value)}`:''}`),cardMetric('Kỳ trước (đã chốt)',cardRewardText(last,reward.mode),`chi ${money(last.spend)}`),cardMetric('Ước tính 12 kỳ gần nhất',money(card.summary.estimated),`đã nhận thực tế ${money(card.summary.received)}`)].join('');
    const hasCap=current.rows.some(row=>row.cap>0);
    const rows=current.rows.map(row=>`<tr><td>${esc(row.name)}<small>${(()=>{const match=[...row.categories,...row.keywords];return match.length?`${esc(match.slice(0,5).join(', '))}${match.length>5?` +${match.length-5}`:''}`:'Mọi chi tiêu còn lại'})()}</small></td><td class="num-col">${money(row.spend)}</td><td class="num-col">${points?`${numberText(row.rate,2)} điểm / ${money(reward.unit)}`:`${numberText(row.rate,2)}%`}</td><td class="num-col">${unitText(row.reward)}</td>${hasCap?`<td class="num-col">${row.cap>0?`${unitText(row.cap)}${row.capped?' <span class="health-status warn">Chạm trần</span>':''}`:'—'}</td>`:''}</tr>`).join('');
    const notes=[!current.eligible?`Chi tiêu kỳ này ${money(current.spend)} chưa đạt mức tối thiểu ${money(current.minSpend)} (còn thiếu ${money(current.minSpend-current.spend)}), nên kỳ này chưa được tính ưu đãi.`:'',current.totalCapped?`Cả thẻ chạm trần ${unitText(current.cap)} mỗi kỳ (theo các quy tắc sẽ là ${unitText(current.uncapped)}).`:'',current.excludedSpend>0?`${money(current.excludedSpend)} chi vào hạng mục không được ${points?'tích điểm':'hoàn tiền'} nên không tính.`:'',points&&estimate?`${numberText(estimate.reported,0)} điểm ngân hàng báo ngày ${formatDay(estimate.asOf)} + ${numberText(estimate.credited,0)} điểm các kỳ đã chốt sau đó (chưa gồm ${numberText(estimate.pending,0)} điểm đang tích ở kỳ này). Điểm đã đổi hoặc hết hạn chỉ được biết khi bạn cập nhật lại số điểm.${estimate.stale?' Lần cập nhật đã quá cũ, hãy cập nhật lại.':''}`:''].filter(Boolean).map(text=>`<p class="health-note">${text}</p>`).join('');
    const cycles=reward.history.map(item=>`<tr><td>${formatDay(item.close)}</td><td class="num-col">${money(item.spend)}</td><td class="num-col">${points?`${cardPoints(item.reward)}${item.value?` ≈ ${money(item.value)}`:''}`:money(item.reward)}</td></tr>`).join('');
    return `<section class="invest-detail-section card-sec"><h3>${points?'Tích điểm':'Hoàn tiền theo chi tiêu'}${tip('card.reward')}</h3><div class="card-metrics">${metrics}</div>
      <h4 class="card-subhead">Kỳ đang mở theo từng quy tắc</h4><div class="health-table-wrap"><table class="invest-table card-rules-table"><thead><tr><th>Quy tắc</th><th class="num-col">Chi tiêu</th><th class="num-col">Mức thưởng</th><th class="num-col">Ước tính</th>${hasCap?'<th class="num-col">Tối đa mỗi kỳ</th>':''}</tr></thead><tbody>${rows}</tbody></table></div>${notes}
      <div class="invest-actions">${points?`<button type="button" class="btn-save" data-card-action="points" data-id="${card.id}"><i data-lucide="award"></i> Cập nhật số điểm</button>`:''}<button type="button" class="${points?'btn-save-outline':'btn-save'}" data-card-action="entry" data-kind="reward" data-id="${card.id}"><i data-lucide="hand-coins"></i> Ghi hoàn tiền nhận được</button></div>
      <details class="card-details"><summary>12 kỳ sao kê gần nhất</summary><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày chốt</th><th class="num-col">Chi tiêu</th><th class="num-col">Ưu đãi ước tính</th></tr></thead><tbody>${cycles}</tbody></table></div></details></section>`;
  }
  function cardPanel(card){
    const [tone,label]=card.configured?CARD_STATUS[card.statement.status]:['none','Chưa thiết lập'],subtitle=[card.meta?.bank,card.limit?`hạn mức ${money(card.limit)}`:'',card.active?'':'Đã tắt'].filter(Boolean).map(esc).join(' · ')||'Thẻ tín dụng';
    const head=`<div class="invest-detail-title card-title"><span class="invest-icon card"><i data-lucide="credit-card"></i></span><div><h2>${esc(card.name)}</h2><small>${subtitle}</small></div><span class="health-status ${tone}">${label}</span>${cardMenu(card)}</div>`;
    if(!card.configured)return `<div class="card-panel">${head}<p class="health-note">Dư nợ hiện tại ${money(card.debt)}. Khai báo ngày chốt sao kê, ngày đến hạn, phí thường niên và cơ chế hoàn tiền/tích điểm để theo dõi thẻ này.</p><div class="invest-actions"><button type="button" class="btn-save" data-card-action="edit" data-id="${card.id}"><i data-lucide="sliders-horizontal"></i> Thiết lập thẻ</button></div></div>`;
    const sum=card.summary,net=sum.received+sum.refunds-sum.fees;
    const efficiency=`<section class="invest-detail-section card-sec card-wide"><h3>Hiệu quả dùng thẻ 12 tháng${tip('card.net')}</h3><div class="card-metrics">${cardMetric('Phí và lãi phạt đã trả',`<span class="${sum.fees?'neg':''}">${money(sum.fees)}</span>`,sum.refunds?`đã được hoàn ${money(sum.refunds)}`:'')}${cardMetric('Hoàn tiền đã ghi sổ',`<span class="pos">${money(sum.received)}</span>`)}${cardMetric('Chênh lệch thực tế',`<span class="${net<0?'neg':'pos'}">${signedMoney(net)}</span>`,'hoàn tiền + hoàn phí − phí')}${card.reward?cardMetric('Chênh lệch nếu nhận đủ ưu đãi ước tính',`<span class="${sum.netEstimated<0?'neg':'pos'}">${signedMoney(sum.netEstimated)}</span>`,`ưu đãi ước tính ${money(sum.estimated)}`):''}</div></section>`;
    const entries=`<details class="card-details card-wide"><summary>Phí và hoàn tiền đã ghi (${card.entries.length})</summary>${cardTxnRows(card.entries.map(entry=>({...entry,cardId:card.id})),'Chưa ghi khoản phí hoặc hoàn tiền nào.')}</details>`;
    return `<div class="card-panel">${head}<div class="card-sections"><div class="card-col">${cardPaymentSection(card)}${cardFeeSection(card)}</div><div class="card-col">${cardRewardSection(card)}</div>${efficiency}</div>${entries}</div>`;
  }
  function renderCards(){
    const data=state.cards;if(!data)return;
    const active=data.cards.filter(card=>card.active),inactive=data.cards.filter(card=>!card.active),set=active.filter(card=>card.configured);
    const summary=active.length?`<div class="report-metric-grid"><div class="report-metric net"><span>Tổng dư nợ thẻ</span><strong>${money(investTotal(active,card=>card.debt))}</strong><small>${active.length} thẻ đang hoạt động · được trừ khỏi thanh khoản khi tính số tháng sống được</small></div><div class="report-metric"><span>Còn phải trả theo sao kê</span><strong>${money(investTotal(set,card=>card.statement.remaining))}</strong><small>${set.length?'Cộng các kỳ sao kê gần nhất chưa thanh toán đủ':'Chưa có thẻ nào được thiết lập'}</small></div><div class="report-metric"><span>Hạn mức khả dụng</span><strong>${set.some(card=>card.limit>0)?(()=>{const seen=new Set();return money(investTotal(set.filter(card=>{if(!(card.limit>0))return false;const key=card.limitShared?card.limitShared.group:card.id;if(seen.has(key))return false;seen.add(key);return true}),card=>card.available))})():'—'}</strong><small>Hạn mức trừ dư nợ hiện tại</small></div><div class="report-metric"><span>Ưu đãi ước tính 12 kỳ</span><strong>${money(investTotal(set,card=>card.summary.estimated))}</strong><small>Hoàn tiền hoặc điểm quy ra tiền, chưa trừ phí</small></div></div>`:'';
    const closed=inactive.length?`<details class="card-details"><summary>Thẻ đã tắt (${inactive.length})</summary>${inactive.map(card=>`<div class="card-closed"><span>${esc(card.name)}</span><span>${money(card.balance)}</span></div>`).join('')}</details>`:'';
    $('#cardsContent').innerHTML=summary+(active.map(cardPanel).join('')||'<div class="api-empty">Chưa có thẻ tín dụng. Bấm “Thêm thẻ tín dụng” để tạo thẻ và khai báo ngày sao kê, phí và hoàn tiền.</div>')+closed;
    lucide.createIcons();
  }
  async function loadCards(){
    try{const [result,assets]=await Promise.all([api('/cards'),api('/accounts?type=asset')]);state.cards=result.data;state.assets=assets.data;state.loadedAt.cards=Date.now();renderCards()}
    catch(error){$('#cardsContent').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`;toast(`Không tải được dữ liệu thẻ tín dụng: ${error.message}`,true)}
  }
  // Nhắc ở Trang chủ: thẻ còn nợ sao kê và quá hạn hoặc sắp đến hạn.
  async function loadCardAlerts(){
    const box=$('#cardAlerts');
    try{
      const alerts=(await api('/cards')).data.alerts;box.hidden=!alerts.length;
      box.innerHTML=alerts.map(item=>`<button type="button" class="card-alert ${item.status}" data-open-cards="1"><i data-lucide="${item.status==='overdue'?'alert-triangle':'credit-card'}"></i><span><b>${esc(item.name)}</b>: ${item.status==='overdue'?`quá hạn ${cardDays(item.days)}, còn ${money(item.remaining)} chưa trả${item.lateInterest?` (lãi trả chậm ước tính ${money(item.lateInterest)})`:''}`:`cần trả ${money(item.remaining)} trước ${formatDay(item.due)} (${item.days?`còn ${cardDays(item.days)}`:'hôm nay'})`}</span><i data-lucide="chevron-right"></i></button>`).join('');lucide.createIcons();
    }catch{box.hidden=true}
  }
  // --- Thiết lập thẻ ---
  const cardRuleRow=(rule,points)=>`<div class="card-rule"><input type="text" class="form-input" data-rule="name" placeholder="Tên, ví dụ: Trực tuyến nước ngoài" value="${esc(rule.name||'')}" maxlength="40"><input type="text" class="form-input" data-rule="categories" placeholder="Hạng mục (ngăn cách bằng dấu phẩy)" value="${esc((rule.categories||[]).join(', '))}"><input type="text" class="form-input" data-rule="keywords" placeholder="Từ khóa trong diễn giải, ví dụ: shopee, grab" value="${esc((rule.keywords||[]).join(', '))}"><input type="number" class="form-input" data-rule="rate" min="0" step="any" placeholder="${points?'Điểm':'% hoàn'}" value="${rule.rate??''}"><input type="number" class="form-input" data-rule="cap" min="0" step="any" placeholder="Tối đa/kỳ" value="${rule.cap||''}"><button type="button" class="invest-row-del" data-rule-remove title="Xóa quy tắc"><i data-lucide="trash-2"></i></button></div>`;
  function syncCardRewardFields(){
    const mode=$('#cardRewardMode').value,points=mode==='points';
    $('#cardRewardBox').hidden=!mode;$$('[data-points-only]').forEach(row=>row.hidden=!points);
    $('#cardRulesHint').textContent=`${points?'Số điểm tích cho mỗi mức chi tiêu ở trên; “Tối đa/kỳ” tính bằng điểm.':'% hoàn trên số tiền chi; “Tối đa/kỳ” tính bằng đồng.'} Quy tắc có hạng mục hoặc từ khóa được xét trước, theo thứ tự từ trên xuống; quy tắc để trống cả hai là mức mặc định cho phần còn lại.`;
    $('#cardRewardCapLabel').textContent=points?'Tối đa mỗi kỳ cho cả thẻ (điểm)':'Tối đa mỗi kỳ cho cả thẻ (đ)';
    $$('#cardRules [data-rule="rate"]').forEach(input=>input.placeholder=points?'Điểm':'% hoàn');
  }
  function setCardRewardFields(reward){
    const points=reward.mode==='points';
    $('#cardRewardMode').value=reward.mode||'';$('#cardRewardUnit').value=reward.unit||10000;$('#cardPointValue').value=reward.pointValue||'';$('#cardRewardMin').value=reward.minSpend||'';$('#cardRewardCap').value=reward.cap||'';
    $('#cardRewardExcluded').value=(reward.excluded||[]).join(', ');$('#cardRewardExcludedKw').value=(reward.excludedKeywords||[]).join(', ');$('#cardRewardExcludedMcc').value=(reward.excludedMcc||[]).join(', ');$('#cardRewardRounding').value=reward.rounding==='round'?'round':'floor';
    $('#cardRules').innerHTML=(reward.rules?.length?reward.rules:[{name:'Mặc định',categories:[],rate:points?1:0.5,cap:0}]).map(rule=>cardRuleRow(rule,points)).join('');
    syncCardRewardFields();lucide.createIcons();
  }
  // Mẫu thẻ: điền điều khoản chung của sản phẩm; ngày chốt sao kê, hạn mức và lãi suất là của riêng từng khách hàng nên giữ nguyên.
  function applyCardPreset(){
    const preset=(state.cards?.presets||[]).find(item=>item.key===$('#cardPreset').value),note=$('#cardPresetNote');
    note.textContent='';if(!preset)return;
    const meta=preset.meta,fee=meta.annualFee||{};
    note.innerHTML=`${esc(preset.note)} <a href="${esc(preset.source)}" target="_blank" rel="noopener">Xem trang sản phẩm</a>`;
    if(meta.bank)$('#cardBank').value=meta.bank;
    $('#cardDueDay').value=meta.dueDay||'';$('#cardDueOffset').value=meta.dueOffset||'';
    $('#cardLateFeePct').value=meta.lateFee?.pct||'';$('#cardLateFeeMin').value=meta.lateFee?.min||'';$('#cardLateFeeMax').value=meta.lateFee?.max||'';
    if(meta.minPayPct)$('#cardMinPay').value=meta.minPayPct;if(meta.minPayFloor)$('#cardMinFloor').value=meta.minPayFloor;
    $('#cardFeeAmount').value=fee.amount||'';$('#cardFeeWaive').value=fee.waiveSpend||'';
    setCardRewardFields(meta.reward||{});
  }
  function openCardSetup(mode,card=null){
    const meta=card?.meta||{},fee=meta.annualFee||{},presets=state.cards?.presets||[];
    state.cardModal={mode,id:card?.id||null};
    $('#cardSetupTitle').textContent=mode==='create'?'Thêm thẻ tín dụng':`Thiết lập thẻ · ${card.name}`;
    $('#cardPresetRow').hidden=!presets.length;$('#cardPreset').innerHTML=`<option value="">Nhập tay</option>${presets.map(item=>`<option value="${esc(item.key)}">${esc(item.label)}</option>`).join('')}`;$('#cardPresetNote').textContent='';
    $('#cardNameRow').hidden=mode!=='create';$('#cardName').value='';
    $('#cardBank').value=meta.bank||'';$('#cardLimit').value=meta.limit||'';$('#cardStatementDay').value=meta.statementDay||'';$('#cardDueDay').value=meta.dueDay||'';$('#cardDueOffset').value=meta.dueOffset||'';$('#cardMinPay').value=meta.minPayPct||'';$('#cardMinFloor').value=meta.minPayFloor||'';$('#cardLimitGroup').value=meta.limitGroup||'';$('#cardApr').value=meta.apr||'';
    $('#cardLateFeePct').value=meta.lateFee?.pct||'';$('#cardLateFeeMin').value=meta.lateFee?.min||'';$('#cardLateFeeMax').value=meta.lateFee?.max||'';
    $('#cardPayFrom').innerHTML=`<option value="">Chưa chọn</option>${cardSources().map(item=>`<option value="${item.id}">${esc(item.name)}</option>`).join('')}`;$('#cardPayFrom').value=meta.payFromId||'';
    // Chưa khai báo phí thì gợi ý theo lần thu phí thường niên gần nhất đã có trong sổ.
    const hint=card?.feeHint||card?.fee?.history?.find(item=>item.kind==='annualFee'),hintDate=hint?.date||'';
    $('#cardFeeAmount').value=fee.amount||hint?.amount||'';$('#cardFeeWaive').value=fee.waiveSpend||'';$('#cardFeeDay').value=fee.day||(hintDate?Number(hintDate.slice(8)):'');
    $('#cardFeeMonth').innerHTML=Array.from({length:12},(_,index)=>`<option value="${index+1}">Tháng ${index+1}</option>`).join('');$('#cardFeeMonth').value=String(fee.month||(hintDate?Number(hintDate.slice(5,7)):1));
    setCardRewardFields(meta.reward||{});
    $('#cardSetupModal').classList.add('open');lucide.createIcons();
  }
  const closeCardSetup=()=>{state.cardModal=null;$('#cardSetupModal').classList.remove('open')};
  async function saveCardSetup(){
    const modal=state.cardModal;if(!modal)return;
    const mode=$('#cardRewardMode').value,button=$('#saveCardSetup'),num=id=>$(id).value.trim();
    const body={name:num('#cardName'),bank:num('#cardBank'),limit:num('#cardLimit'),statementDay:num('#cardStatementDay'),dueDay:num('#cardDueDay'),dueOffset:num('#cardDueOffset'),minPayPct:num('#cardMinPay'),minPayFloor:num('#cardMinFloor'),limitGroup:num('#cardLimitGroup'),apr:num('#cardApr'),payFromId:$('#cardPayFrom').value,lateFeePct:num('#cardLateFeePct'),lateFeeMin:num('#cardLateFeeMin'),lateFeeMax:num('#cardLateFeeMax'),
      annualFee:{amount:num('#cardFeeAmount'),waiveSpend:num('#cardFeeWaive'),month:$('#cardFeeMonth').value,day:num('#cardFeeDay')}};
    if(mode)body.reward={mode,unit:num('#cardRewardUnit'),pointValue:num('#cardPointValue'),minSpend:num('#cardRewardMin'),cap:num('#cardRewardCap'),excluded:num('#cardRewardExcluded'),excludedKeywords:num('#cardRewardExcludedKw'),excludedMcc:num('#cardRewardExcludedMcc'),rounding:$('#cardRewardRounding').value,rules:$$('#cardRules .card-rule').map(row=>({name:$('[data-rule="name"]',row).value,categories:$('[data-rule="categories"]',row).value,keywords:$('[data-rule="keywords"]',row).value,rate:$('[data-rule="rate"]',row).value,cap:$('[data-rule="cap"]',row).value}))};
    if(modal.mode==='create'&&!body.name)return toast('Nhập tên thẻ.',true);
    button.disabled=true;
    try{await api(modal.mode==='create'?'/cards':`/cards/${modal.id}/setup`,{method:'POST',body:JSON.stringify(body)});closeCardSetup();toast(modal.mode==='create'?'Đã thêm thẻ tín dụng.':'Đã lưu thông tin thẻ.');invalidateLoaded();await loadCards()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  // --- Thanh toán, ghi phí/hoàn tiền, cập nhật điểm, nhập sao kê ---
  function openCardAction(type,card,kind='annualFee'){
    const today=isoDate(),row=(label,field)=>`<div class="form-row"><label for="cardAct${field.id}">${label}</label>${field.html}</div>`;
    const money_=(id,value,label)=>row(label,{id,html:`<div class="amount-input"><input type="number" id="cardAct${id}" min="0" step="1" value="${value||''}" placeholder="0"><span class="currency">đ</span></div>`});
    const date_=(id,value,label='Ngày')=>row(label,{id,html:`<input type="date" class="form-input" id="cardAct${id}" value="${value}" max="${today}">`});
    const note_=(placeholder)=>row('Ghi chú (không bắt buộc)',{id:'Note',html:`<input type="text" class="form-input" id="cardActNote" maxlength="200" placeholder="${esc(placeholder)}" autocomplete="off">`});
    state.cardAction={type,id:card.id,card};
    let title,body;
    if(type==='pay'){
      const st=card.statement||{remaining:0,minDue:null},sources=cardSources();
      title=`Thanh toán thẻ ${card.name}`;
      const chips=[['Trả đủ kỳ này',st.remaining],['Tối thiểu',st.minDue],['Toàn bộ dư nợ',Math.round(card.debt)]].filter(([,value])=>value>0).map(([label,value])=>`<button type="button" class="health-link-btn" data-card-fill="${Math.round(value)}">${label} · ${money(value)}</button>`).join('');
      body=`<div class="settle-summary">Còn phải trả theo sao kê ${money(st.remaining)} · dư nợ hiện tại ${money(card.debt)}</div><div class="card-chips">${chips}</div>${money_('Amount',st.remaining,'Số tiền thanh toán')}${date_('Date',today)}${row('Trả từ tài khoản',{id:'From',html:`<select class="form-select" id="cardActFrom">${sources.map(item=>`<option value="${item.id}">${esc(item.name)} · ${money(item.balance)}</option>`).join('')}</select>`})}${note_(`Thanh toán thẻ ${card.name}`)}`;
    }else if(type==='entry'){
      title='Ghi phí hoặc hoàn tiền của thẻ';
      body=`${row('Loại khoản',{id:'Kind',html:`<select class="form-select" id="cardActKind">${Object.entries(CARD_ENTRY_LABELS).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select>`})}${money_('Amount',kind==='annualFee'?card.fee?.amount:'','Số tiền')}${date_('Date',today)}${note_('Để trống để dùng diễn giải mặc định')}<p class="form-hint">Phí được ghi là khoản chi từ thẻ (hạng mục ${esc(state.cards.categories.fee)}); hoàn tiền và hoàn phí là khoản thu vào thẻ (hạng mục ${esc(state.cards.categories.reward)}). Dư nợ thẻ thay đổi tương ứng.</p>`;
    }else if(type==='points'){
      const estimate=card.reward?.points;
      title=`Cập nhật số điểm · ${card.name}`;
      body=`${estimate?`<div class="settle-summary">Ước tính hiện có ${cardPoints(estimate.balance)} (ngân hàng báo ${numberText(estimate.reported,0)} ngày ${formatDay(estimate.asOf)})</div>`:''}${row('Số điểm hiện có theo app ngân hàng',{id:'Points',html:'<input type="number" class="form-input" id="cardActPoints" min="0" step="any" placeholder="0">'})}${date_('Date',today,'Tại ngày')}${row('Điểm sắp hết hạn trong 30 ngày tới (không bắt buộc)',{id:'Expiring',html:'<input type="number" class="form-input" id="cardActExpiring" min="0" step="any" placeholder="0">'})}<p class="form-hint">Từ lần cập nhật này, ứng dụng cộng thêm điểm ước tính của các kỳ sao kê đã chốt. Cập nhật lại sau khi đổi điểm hoặc khi điểm hết hạn.</p>`;
    }else{
      title=`Nhập sao kê của ngân hàng · ${card.name}`;
      const recorded=close=>(card.meta.statements||[]).find(item=>item.close===close);
      body=`${row('Kỳ sao kê (ngày chốt)',{id:'Close',html:`<select class="form-select" id="cardActClose">${card.statements.map(item=>`<option value="${item.close}">${formatDay(item.close)}${recorded(item.close)?' · đã nhập':''}</option>`).join('')}</select>`})}${money_('Amount',recorded(card.statements[0].close)?.amount,'Tổng dư nợ trên sao kê')}${money_('MinDue',recorded(card.statements[0].close)?.minDue,'Thanh toán tối thiểu (không bắt buộc)')}<p class="form-hint">Để trống số tiền rồi xác nhận để xóa sao kê đã nhập (quay về số ước tính từ sổ).</p>`;
    }
    $('#cardActionTitle').textContent=title;$('#cardActionBody').innerHTML=body;
    if(type==='entry')$('#cardActKind').value=kind;
    $('#cardActionModal').classList.add('open');lucide.createIcons();
  }
  const closeCardAction=()=>{state.cardAction=null;$('#cardActionModal').classList.remove('open')};
  async function confirmCardAction(){
    const action=state.cardAction;if(!action)return;
    const value=id=>($(`#cardAct${id}`)?.value??'').trim(),button=$('#confirmCardAction');
    const requests={
      pay:['pay',{amount:value('Amount'),date:value('Date'),fromId:value('From'),note:value('Note')},'Đã ghi khoản thanh toán thẻ.'],
      entry:['entry',{kind:value('Kind'),amount:value('Amount'),date:value('Date'),note:value('Note')},'Đã ghi vào thẻ.'],
      points:['points',{value:value('Points'),date:value('Date'),expiring:value('Expiring')},'Đã cập nhật số điểm.'],
      statement:['statement',{close:value('Close'),amount:value('Amount'),minDue:value('MinDue')},'Đã lưu sao kê.']
    }[action.type];
    if(!requests)return;
    button.disabled=true;
    try{await api(`/cards/${action.id}/${requests[0]}`,{method:'POST',body:JSON.stringify(requests[1])});closeCardAction();toast(requests[2]);invalidateLoaded();await loadCards()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  function handleCardClick(event){
    const trigger=event.target.closest('[data-card-menu]');
    if(trigger){event.stopPropagation();const menu=trigger.closest('.account-action-menu');$$('.account-action-menu.open').forEach(item=>{if(item!==menu)item.classList.remove('open')});menu.classList.toggle('open');return}
    const button=event.target.closest('[data-card-action]');if(!button||button.disabled)return;
    const {cardAction:action,id}=button.dataset,card=state.cards?.cards.find(item=>String(item.id)===String(id));
    if(!card)return;
    if(action==='open-txn')return openTransactionInHistory(button.dataset.txn,id);
    if(action==='history')return openAccountHistory(id);
    if(action==='account'){const account=state.assets.find(item=>String(item.id)===String(id));return account?openEditAccount(account):toast('Không tìm thấy tài khoản.',true)}
    if(action==='edit')return openCardSetup('edit',card);
    if(action==='unset'){
      if(!confirm(`Gỡ thiết lập thẻ “${button.dataset.name}”? Số điểm và sao kê đã nhập sẽ mất; tài khoản và giao dịch vẫn còn.`))return;
      return api(`/cards/${id}/unset`,{method:'POST',body:'{}'}).then(async()=>{toast('Đã gỡ thiết lập thẻ.');invalidateLoaded();await loadCards()}).catch(error=>toast(error.message,true));
    }
    openCardAction(action,card,button.dataset.kind);
  }
  $('#cardsContent').addEventListener('click',handleCardClick);
  $('#cardAlerts').addEventListener('click',event=>{if(event.target.closest('[data-open-cards]'))openCardsTab()});
  $('#refreshCards').addEventListener('click',async()=>{const button=$('#refreshCards');button.disabled=true;try{await api('/refresh',{method:'POST'});invalidateLoaded();await loadCards()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#openAddCard').addEventListener('click',()=>{if(state.cards)openCardSetup('create');else loadCards().then(()=>openCardSetup('create'))});
  $('#closeCardSetup').addEventListener('click',closeCardSetup);$('#cancelCardSetup').addEventListener('click',closeCardSetup);$('#saveCardSetup').addEventListener('click',saveCardSetup);
  $('#cardRewardMode').addEventListener('change',syncCardRewardFields);
  $('#cardPreset').addEventListener('change',applyCardPreset);
  $('#addCardRule').addEventListener('click',()=>{$('#cardRules').insertAdjacentHTML('beforeend',cardRuleRow({},$('#cardRewardMode').value==='points'));syncCardRewardFields();lucide.createIcons()});
  $('#cardRules').addEventListener('click',event=>{const remove=event.target.closest('[data-rule-remove]');if(remove)remove.closest('.card-rule').remove()});
  $('#closeCardAction').addEventListener('click',closeCardAction);$('#cancelCardAction').addEventListener('click',closeCardAction);$('#confirmCardAction').addEventListener('click',confirmCardAction);
  $('#cardActionBody').addEventListener('click',event=>{const fill=event.target.closest('[data-card-fill]');if(fill)$('#cardActAmount').value=fill.dataset.cardFill});
  $('#cardActionBody').addEventListener('change',event=>{
    const action=state.cardAction;if(!action)return;
    if(event.target.id==='cardActKind'&&action.type==='entry'&&event.target.value==='annualFee'&&!$('#cardActAmount').value)$('#cardActAmount').value=action.card.fee?.amount||'';
    if(event.target.id==='cardActClose'){const saved=(action.card.meta.statements||[]).find(item=>item.close===event.target.value);$('#cardActAmount').value=saved?.amount??'';$('#cardActMinDue').value=saved?.minDue??''}
  });
  const isInvestTab=()=>$('#page-wallet').classList.contains('active')&&$('#wc-invest').classList.contains('active');
  function openInvestTab(){$('#nav-wallet').click();$('.w-tab[data-wtarget="invest"]').click()}
  function openInvestAccount(id){openInvestTab();state.investDetailId=String(id);history.replaceState(null,'',`#invest-${id}`);renderInvestDetail()}
  async function openAccountHistory(accountId){$('#txnAccountFilter').value=String(accountId);$('#txnPeriod').value='all';$('#nav-transactions').click();await loadHistory()}
  // ===== Sức khỏe tài chính =====
  const pctText=(value,digits=1)=>value===null||value===undefined?'—':`${(value*100).toLocaleString('vi-VN',{maximumFractionDigits:digits})}%`;
  const monthsText=value=>value===null||value===undefined?'—':`${value.toLocaleString('vi-VN',{maximumFractionDigits:1})} tháng`;
  const signedMoney=value=>`${value>0?'+':''}${money(value)}`;
  const monthLabel=value=>{const [year,month]=value.split('-');return `T${Number(month)}/${year.slice(2)}`};
  const runwayClass=(months,health)=>months===null?'':months<health.runway.min?'neg':months<health.runway.target?'warn':'pos';
  // Số tháng sống được theo 3 nhóm tài sản (số liệu và chuỗi theo tháng do máy chủ tính và lưu).
  function renderHealthRunway(health){
    const runway=health.runway,now=runway.now,tiers=[
      {key:'tier1',label:'Nhóm 1 · Thanh khoản + tiết kiệm',color:'#ef4444',detail:`Tài khoản thanh khoản ${money(now.liquid)} + tiết kiệm ${money(now.savings)}`},
      {key:'tier2',label:'Nhóm 2 · Thêm tài khoản đầu tư',color:'#3b82f6',detail:`Nhóm 1 + đầu tư ${money(now.investments)} (vàng, ngoại tệ theo giá hiện tại)`},
      {key:'tier3',label:'Nhóm 3 · Toàn bộ tài sản ròng',color:'#10b981',detail:`Nhóm 2 + tài sản khác, cho vay, trừ nợ vay (${signedMoney(Math.round(now.others))})`}
    ];
    $('#healthRunwayLiving').innerHTML=`Tài sản chia chi phí sinh hoạt TB ${runway.window} tháng trước: <b>${money(runway.livingCost)}</b>/tháng${tip('runway.living')}`;
    $('#healthRunwayCards').innerHTML=tiers.map(tier=>`<div class="report-metric runway-${tier.key}"><span>${tier.label}${tip('runway.'+tier.key)}</span><strong class="${runwayClass(now[`${tier.key}Months`],health)}">${monthsText(now[`${tier.key}Months`])}</strong><small>${money(now[tier.key])} · ${tier.detail}</small></div>`).join('');
    const excluded=runway.groups.filter(group=>group.key!=='living'&&group.amount>0);
    $('#healthRunwayNote').innerHTML=`Mức khuyến nghị ${runway.min}–${runway.target} tháng (hai vạch đứt). Chi phí sinh hoạt chỉ gồm các hạng mục thuộc nhóm “Chi phí sinh hoạt”${excluded.length?`; đã loại (TB/tháng): ${excluded.map(group=>`${esc(group.label)} ${money(group.amount)}`).join(', ')}`:''}. Đổi cách phân nhóm trong <a href="#settings-categories" data-open-settings="categories" class="card-link">Cài đặt</a>.${runway.overdrawn.length?` Ví đang âm (chi hộ chưa ghi nguồn tiền) không tính: ${runway.overdrawn.map(item=>`${esc(item.name)} −${money(item.amount)}`).join(', ')}.`:''}`;
    state.healthCharts.runway?.destroy();
    const series=runway.series||[];
    if(typeof Chart==='undefined'||!series.length)return;
    const line=tier=>({label:tier.label,data:series.map(point=>point[`${tier.key}Months`]===null?null:Math.round(point[`${tier.key}Months`]*10)/10),borderColor:tier.color,backgroundColor:tier.color,pointBackgroundColor:series.map(point=>point.source==='recorded'?tier.color:'#fff'),pointBorderColor:tier.color,pointRadius:3.5,borderWidth:2,tension:.25});
    const guide=(label,value,color)=>({label,data:series.map(()=>value),borderColor:color,borderDash:[6,4],borderWidth:1.5,pointRadius:0,pointHitRadius:0});
    state.healthCharts.runway=new Chart($('#healthRunwayChart'),{type:'line',data:{labels:series.map((point,index)=>index===series.length-1?'Hôm nay':monthLabel(point.date.slice(0,7))),datasets:[...tiers.map(line),guide(`Tối thiểu ${runway.min} tháng`,runway.min,'#f59e0b'),guide(`Mục tiêu ${runway.target} tháng`,runway.target,'#a855f7')]},
      options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom',labels:{boxWidth:12,font:{size:11}}},tooltip:{filter:item=>item.datasetIndex<3,callbacks:{
        label:context=>`${context.dataset.label}: ${context.raw===null?'—':monthsText(context.raw)}`,
        footer:items=>{const point=series[items[0]?.dataIndex];return point?[`Nhóm 1 ${money(point.tier1)} · nhóm 2 ${money(point.tier2)} · nhóm 3 ${money(point.tier3)}`,`Chi sinh hoạt TB ${money(point.living)}/tháng`,point.source==='recorded'?'Số liệu đã chụp và lưu':'Ước tính suy ngược từ giao dịch']:[]}
      }}},scales:{x:{grid:{display:false}},y:{ticks:{callback:value=>`${value} th`}}}}});
  }
  // Thu chi & tiết kiệm: 12 tháng gần nhất theo đúng số liệu Sức khỏe tài chính (không theo bộ lọc thời gian).
  function renderFlowCharts(health){
    const flow=health.flow,rows=flow.rows,rateText=rate=>rate===null?'—':rate<-1?'< −100%':pctText(rate);
    $('#healthRateNote').textContent=`Cột xanh đạt mốc ${flow.target}%. Chi vào nhóm ${flow.exemptLabels.join(', ')} không bị trừ khi tính tỷ lệ (đổi nhóm trong Cài đặt). Tháng không có thu nhập không tính tỷ lệ; cột được cắt ở ±100%.`;
    $('#reportFlowTable').innerHTML=`<table class="health-table flow-table"><thead><tr><th>Tháng</th><th class="num-col">Thu</th><th class="num-col">Chi</th><th class="num-col">Chi sinh hoạt</th><th class="num-col">Dòng tiền ròng</th><th class="num-col">Tỷ lệ tiết kiệm</th></tr></thead><tbody>${[...rows].reverse().map(row=>`<tr><td><b>${monthLabel(row.month)}</b>${row.month===health.month?'<small>đang diễn ra</small>':''}</td><td class="num-col">${money(row.income)}</td><td class="num-col">${money(row.expense)}</td><td class="num-col">${money(row.livingExpense)}</td><td class="num-col ${row.net<0?'neg':'pos'}">${signedMoney(row.net)}</td><td class="num-col ${row.rate===null?'':row.rate*100>=flow.target?'pos':'neg'}">${rateText(row.rate)}</td></tr>`).join('')}</tbody></table>`;
    if(typeof Chart==='undefined')return;
    if(state.reportCashflowChart)state.reportCashflowChart.destroy();
    state.reportCashflowChart=new Chart($('#reportCashflowChart'),{type:'bar',data:{labels:rows.map(row=>monthLabel(row.month)),datasets:[{label:'Thu nhập',data:rows.map(row=>row.income),backgroundColor:'rgba(16,185,129,.78)',borderRadius:5},{label:'Chi tiêu',data:rows.map(row=>row.expense),backgroundColor:'rgba(239,68,68,.72)',borderRadius:5}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'top'},tooltip:{callbacks:{label:context=>`${context.dataset.label}: ${money(context.raw)}`,footer:items=>{const row=rows[items[0]?.dataIndex];return row?`Ròng ${signedMoney(row.net)} · tiết kiệm ${rateText(row.rate)}`:''}}}},scales:{x:{grid:{display:false}},y:moneyAxis(rows.flatMap(row=>[row.income,row.expense]))}}});
    state.healthCharts.rate?.destroy();
    state.healthCharts.rate=new Chart($('#healthRateChart'),{type:'bar',data:{labels:rows.map(row=>monthLabel(row.month)),datasets:[
      {type:'bar',label:'Tỷ lệ tiết kiệm',data:rows.map(row=>row.rate===null?null:Math.max(-100,Math.min(100,row.rate*100))),backgroundColor:rows.map(row=>row.rate!==null&&row.rate*100>=flow.target?'rgba(16,185,129,.78)':'rgba(239,68,68,.65)'),borderRadius:4,order:2},
      {type:'line',label:`Mốc ${flow.target}%`,data:rows.map(()=>flow.target),borderColor:'#f59e0b',borderDash:[6,4],borderWidth:2,pointRadius:0,order:1}
    ]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'top'},tooltip:{callbacks:{label:context=>context.dataset.type==='line'?context.dataset.label:`Tỷ lệ tiết kiệm: ${rateText(rows[context.dataIndex].rate)} · ròng ${signedMoney(rows[context.dataIndex].net)}`}}},scales:{x:{grid:{display:false}},y:{min:-100,max:100,ticks:{callback:value=>`${value}%`}}}}});
  }
  function renderNetWorth(health){
    const net=health.netWorth,total=net.composition.reduce((sum,item)=>sum+item.value,0);
    $('#healthNetWorth').textContent=money(net.current);
    $('#healthComposition').innerHTML=net.composition.map(item=>`<div class="health-composition-row"><span>${esc(item.label)}</span><div class="health-bar thin"><span style="width:${total?item.value/total*100:0}%"></span></div><strong>${money(item.value)}</strong><em>${pctText(total?item.value/total:null)}</em></div>`).join('')+(net.overdrawn.length?`<p class="health-note">Ví đang âm: ${net.overdrawn.map(item=>`${esc(item.name)} −${money(item.amount)}`).join(', ')}. Có trong tài sản ròng nhưng không tính là nợ.</p>`:'')+(health.debt.allowance>0?`<p class="health-note">Cho vay đã trừ dự phòng phải thu khó đòi ${money(health.debt.allowance)}.</p>`:'')+`<p class="health-note">Nợ phải trả ${money(health.debt.total)} đã trừ trong tài sản ròng · xem <a href="#reports-debt" data-report-link="debt" class="card-link">Nợ &amp; cho vay</a>.</p>`;
    if(typeof Chart==='undefined')return;
    state.healthCharts.netWorth?.destroy();
    state.healthCharts.netWorth=new Chart($('#healthNetWorthChart'),{type:'line',data:{labels:net.series.map((point,index)=>index===net.series.length-1?'Hôm nay':monthLabel(point.date.slice(0,7))),datasets:[{label:'Tài sản ròng',data:net.series.map(point=>point.value),borderColor:'#4f46e5',backgroundColor:'rgba(79,70,229,.12)',fill:true,tension:.25,pointRadius:3}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:context=>money(context.raw)}}},scales:{x:{grid:{display:false}},y:{ticks:{callback:value=>`${(value/1e9).toLocaleString('vi-VN',{maximumFractionDigits:2})} tỷ`}}}}});
  }
  // Đầu tab Nợ & cho vay: chỉ số nợ tổng hợp; danh sách từng khoản vay nằm ở tab "Còn nợ" bên dưới nên ở đây chỉ nêu thẻ tín dụng.
  function renderDebtSummary(health){
    const debt=health.debt,limitClass=debt.serviceRatio===null?'':debt.serviceRatio*100>=debt.danger?'neg':debt.serviceRatio*100>=debt.warn?'warn':'pos',cards=debt.rows.filter(item=>item.kind==='card'),loans=debt.rows.filter(item=>item.kind!=='card');
    $('#healthDebt').innerHTML=`<div class="report-card-heading"><div><h3>Tổng quan nợ${tip('debt.total')}</h3><p>Dư nợ phải trả gồm nợ vay và thẻ tín dụng, theo số dư hiện tại</p></div><strong class="${debt.total?'neg':'pos'}">${money(debt.total)}</strong></div>`
      +`<div class="health-mini-grid"><div><span>Nợ / tài sản${tip('debt.toAssets')}</span><strong>${pctText(debt.toAssets,2)}</strong><small>Tài sản ${money(debt.assets)}</small></div><div><span>Nợ / thu nhập 12 tháng${tip('debt.toIncome')}</span><strong>${pctText(debt.toIncome,2)}</strong><small>Thu nhập 12 tháng trước</small></div><div><span>Trả nợ / thu nhập tháng${tip('debt.service')}</span><strong class="${limitClass}">${pctText(debt.serviceRatio)}</strong><small>${money(debt.monthlyRepay)} / ${money(debt.monthlyIncome)} · nên dưới ${debt.warn}–${debt.danger}%</small></div></div>`
      +`<p class="health-note">Nợ vay ${money(loans.reduce((sum,item)=>sum+item.amount,0))} (${loans.length} khoản, chi tiết ở tab “Còn nợ”)${cards.length?` · thẻ tín dụng ${cards.map(item=>`${esc(item.name)} ${money(item.amount)}`).join(', ')}`:''}. Cho vay chưa thu ${money(debt.receivables)}${debt.allowance>0?`, đã trừ dự phòng ${money(debt.allowance)} (còn ${money(debt.receivablesNet)} tính vào tài sản)`:' (tính vào tài sản; chưa có dự phòng khó đòi)'} · chi tiết nhóm thu hồi ở tab “Cho vay”.${loans.length?' Lãi suất các khoản vay chưa được nhập nên chưa xếp thứ tự trả nợ.':''}</p>`;
  }
  function renderHealthInvestments(health){
    const inv=health.investments,rows=[],prices=inv.prices||{};
    const yieldCell=(value,suffix='')=>value===null||value===undefined?'<span class="muted">—</span>':`<strong class="${value<0?'neg':'pos'}">${value>0?'+':''}${value.toLocaleString('vi-VN',{maximumFractionDigits:1})}%${suffix}</strong>`;
    if(inv.savings.rows.length){
      const unrated=inv.savings.rows.filter(item=>!item.rate).length;
      rows.push(`<tr><td><b>Tiết kiệm</b><small>${inv.savings.rows.length} sổ</small></td><td class="num-col">${money(inv.savings.principal)}</td><td class="num-col">${inv.savings.rate===null?'<span class="muted">—</span>':`<strong class="pos">${rateText(inv.savings.rate)}%/năm</strong>`}</td><td>${inv.savings.rate===null?'Chưa nhập lãi suất cho sổ nào. Sửa trong Tài khoản › Sổ tiết kiệm.':`Lãi dự thu ${money(inv.savings.accrued)}${unrated?` · ${unrated} sổ chưa có lãi suất`:''}`} · lãi đã nhận 12 tháng ${money(inv.savings.realized12m)}</td></tr>`);
    }
    for(const item of inv.securities){
      const latest=item.years[0],history=item.years.slice(0,6).map(year=>`<span class="${year.profit<0?'neg':'pos'}">${year.year}: ${signedMoney(Math.round(year.profit))}${year.returnPct===null?'':` · ${year.returnPct.toLocaleString('vi-VN',{maximumFractionDigits:1})}%`}</span>`).join('');
      rows.push(`<tr><td><b>Chứng khoán</b><small>${esc(item.name)}</small></td><td class="num-col">${money(item.balance)}</td><td class="num-col">${latest?yieldCell(latest.returnPct):'<span class="muted">—</span>'}${latest?`<small>năm ${latest.year}</small>`:''}</td><td>${latest?`Lợi suất = lãi/lỗ đã hạch toán ÷ số dư bình quân năm. Tổng đã hạch toán ${signedMoney(Math.round(item.totalProfit))}.`:'Chưa hạch toán lãi/lỗ lần nào.'}${item.pendingYear?` Năm ${item.pendingYear} chưa hạch toán.`:''}<div class="health-years">${history}</div><button type="button" class="health-link-btn" data-health-pnl="${item.id}"><i data-lucide="calculator"></i> Hạch toán lãi/lỗ</button></td></tr>`);
    }
    for(const item of [...inv.gold,...inv.forex]){
      const gold=item.kind==='gold',label=gold?'Vàng':`Ngoại tệ ${esc(item.defaultKey)}`;
      if(!item.configured){rows.push(`<tr><td><b>${label}</b><small>${esc(item.name)}</small></td><td class="num-col">${money(item.balance)}</td><td class="num-col"><span class="muted">—</span></td><td>Chưa thiết lập vị thế (số lượng và giá vốn). Vào tab <a href="#invest" data-page="invest" class="card-link">Đầu tư</a> (mục Tài khoản) để thiết lập.</td></tr>`);continue}
      rows.push(`<tr><td><b>${label}</b><small>${esc(item.name)}</small></td><td class="num-col">${money(item.value===null?item.cost:item.value)}</td><td class="num-col">${yieldCell(item.unrealizedPct)}</td><td>${investQuantityText(item.kind,item.quantity,item.defaultKey)} · vốn ${money(item.cost)}${item.unrealized===null?' · chưa có giá hiện tại':` · chưa chốt ${signedMoney(Math.round(item.unrealized))}`}${item.unallocated>1000?` · ${money(item.unallocated)} chưa có số lượng (tính theo sổ sách)`:''}${item.realized?` · đã chốt ${signedMoney(Math.round(item.realized))}`:''}</td></tr>`);
    }
    for(const item of inv.realEstate){const booked=item.entries.length;rows.push(`<tr><td><b>Bất động sản</b><small>${esc(item.name)}</small></td><td class="num-col">${money(item.balance)}</td><td class="num-col"><span class="muted">${booked?'Đã hạch toán':'Chờ bán'}</span></td><td>Giá vốn theo sổ sách.${booked?` Lãi/lỗ đã hạch toán ${signedMoney(Math.round(item.totalProfit))}.`:' Chưa bán nên chưa có lãi/lỗ.'} Khi bán, hạch toán lãi/lỗ ở tab Đầu tư.</td></tr>`)}
    const benchmark=inv.savings.rate===null?'':` Mốc so sánh: lãi tiết kiệm bình quân ${rateText(inv.savings.rate)}%/năm.`;
    const notes=[];
    if(inv.gold.length)notes.push(prices.gold?`${esc(prices.gold.source)} bán ra ${money(prices.gold.price)}/lượng (ngày ${formatDay(prices.gold.date)}${prices.gold.fetchedOn!==health.asOf?`, lấy lần cuối ${formatDay(prices.gold.fetchedOn)}`:''}), lấy từ API finwealth tối đa 1 lần/ngày; giá thu mua thấp hơn.`:'Chưa lấy được giá vàng từ finwealth nên chưa định giá vàng.');
    if(inv.forex.length)notes.push(prices.fx?`Tỷ giá ngày ${formatDay(prices.fx.date)}, lấy tối đa 1 lần/ngày.`:'Chưa lấy được tỷ giá nên chưa định giá ngoại tệ.');
    $('#healthInvestments').innerHTML=`<div class="health-table-wrap"><table class="health-table"><thead><tr><th>Kênh</th><th class="num-col">Giá trị${tip('inv.value')}</th><th class="num-col">Lợi suất${tip('inv.yield')}</th><th>Chi tiết</th></tr></thead><tbody>${rows.join('')||'<tr><td colspan="4" class="api-empty">Chưa có tài khoản đầu tư.</td></tr>'}</tbody></table></div><p class="health-note">${benchmark}${benchmark&&notes.length?' ':''}${notes.join(' ')}</p>`;
  }
  // ===== Tab tổng quan "Sức khỏe tài chính": mỗi thẻ là một chỉ số, bấm vào mở báo cáo con tương ứng =====
  const HEALTH_STATUS={good:['Tốt','circle-check'],warn:['Chú ý','triangle-alert'],bad:['Cần cải thiện','circle-alert'],none:['Chưa đủ dữ liệu','circle-dashed']};
  // Đường xu hướng nhỏ trong thẻ (SVG thuần). bar: cột quanh mốc 0, target: vạch đứt tham chiếu.
  function sparkline(values,{type='line',target=null}={}){
    const known=values.filter(value=>value!==null&&Number.isFinite(value));if(known.length<2)return '';
    const width=120,height=34,all=[...known,...(target===null?[]:[target]),...(type==='bar'?[0]:[])],min=Math.min(...all),max=Math.max(...all),span=max-min||1,y=value=>height-2-(value-min)/span*(height-4),slot=width/values.length;
    const guide=target===null?'':`<line class="guide" x1="0" x2="${width}" y1="${y(target).toFixed(1)}" y2="${y(target).toFixed(1)}"/>`;
    if(type==='bar')return `<svg class="health-spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${values.map((value,index)=>value===null?'':`<rect class="${target!==null&&value>=target?'up':'down'}" x="${(index*slot+slot*.2).toFixed(1)}" y="${Math.min(y(value),y(0)).toFixed(1)}" width="${(slot*.6).toFixed(1)}" height="${Math.max(1,Math.abs(y(value)-y(0))).toFixed(1)}" rx="1.5"/>`).join('')}${guide}</svg>`;
    const points=values.map((value,index)=>value===null?null:`${(index/(values.length-1)*width).toFixed(1)},${y(value).toFixed(1)}`).filter(Boolean).join(' ');
    return `<svg class="health-spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${guide}<polyline points="${points}"/></svg>`;
  }
  function renderHealthOverview(health){
    const runway=health.runway,now=runway.now,flow=health.flow,current=flow.currentMonth||{income:0,expense:0,net:0,rate:null,livingExpense:0},net=health.netWorth,debt=health.debt,budget=health.budget,inv=health.investments;
    const previous=flow.rows.length>1?flow.rows.at(-2):null,vsPrevious=(now,before)=>before>0?` (${now>=before?'+':'−'}${Math.abs(Math.round((now-before)/before*100))}% so với tháng trước)`:'';
    const target=flow.target/100,first=net.series[0],change=net.current-first.value,today=new Date(`${health.asOf}T00:00:00`),daysInMonth=new Date(today.getFullYear(),today.getMonth()+1,0).getDate(),elapsed=today.getDate()/daysInMonth;
    // Chi sinh hoạt tháng này so với mức trung bình, quy theo số ngày đã qua để không báo động sớm đầu tháng.
    const livingPace=runway.livingCost>0?current.livingExpense/elapsed/runway.livingCost:null;
    const positions=[...inv.gold,...inv.forex],investValue=investTotal(positions,item=>item.value===null?item.cost:item.value)+investTotal([...inv.securities,...inv.realEstate],item=>item.balance),unrealized=investTotal(positions.filter(item=>item.unrealized!==null),item=>item.unrealized);
    const tiles=[
      {view:'runway',tip:'tile.runway',icon:'life-buoy',label:'Số tháng sống được',value:monthsText(now.tier1Months),cls:runwayClass(now.tier1Months,health),status:now.tier1Months===null?'none':now.tier1Months>=runway.target?'good':now.tier1Months>=runway.min?'warn':'bad',
        note:`Thanh khoản + tiết kiệm ${money(now.tier1)}. Tính cả đầu tư ${monthsText(now.tier2Months)} · toàn bộ tài sản ${monthsText(now.tier3Months)}. Nên có ${runway.min}–${runway.target} tháng.`,spark:sparkline((runway.series||[]).map(point=>point.tier1Months),{target:runway.min})},
      {view:'cashflow',tip:'tile.savings',icon:'piggy-bank',label:`Tỷ lệ tiết kiệm TB ${flow.window} tháng`,value:pctText(flow.averageRate),cls:flow.averageRate===null?'':flow.averageRate>=target?'pos':'neg',status:flow.averageRate===null?'none':flow.averageRate>=target?'good':flow.averageRate>=0?'warn':'bad',
        note:`Mốc ${flow.target}%. Tháng này ${current.rate===null?'—':current.rate<-1?'< −100%':pctText(current.rate)} (chưa hết tháng).`,spark:sparkline(flow.rows.map(row=>row.rate===null?null:Math.max(-1,Math.min(1,row.rate))),{type:'bar',target})},
      {view:'cashflow',tip:'tile.cashflow',icon:'arrow-left-right',label:'Dòng tiền tháng này',value:signedMoney(current.net),cls:current.net<0?'neg':'pos',status:current.net>=0?'good':'warn',
        note:`Thu ${money(current.income)}${vsPrevious(current.income,previous?.income)} · chi ${money(current.expense)}${vsPrevious(current.expense,previous?.expense)}. Đã qua ${today.getDate()}/${daysInMonth} ngày.`},
      {view:'expense',tip:'tile.living',icon:'shopping-cart',label:'Chi sinh hoạt tháng này',value:money(current.livingExpense),status:livingPace===null?'none':livingPace<=1.05?'good':livingPace<=1.2?'warn':'bad',
        note:runway.livingCost>0?`Bằng ${pctText(current.livingExpense/runway.livingCost,0)} mức TB ${money(runway.livingCost)}/tháng, trong khi tháng đã qua ${pctText(elapsed,0)}.`:'Chưa có chi phí sinh hoạt để so sánh.'},
      {view:'networth',tip:'tile.networth',icon:'landmark',label:'Tài sản ròng',value:money(net.current),status:change>=0?'good':'warn',
        note:`${signedMoney(Math.round(change))}${first.value?` (${change>0?'+':''}${pctText(change/first.value)})`:''} so với cuối ${monthLabel(first.date.slice(0,7))}.`,spark:sparkline(net.series.map(point=>point.value))},
      {view:'debt',tip:'tile.debt',icon:'hand-coins',label:'Nợ phải trả',value:money(debt.total),status:!debt.total?'good':debt.serviceRatio===null?'none':debt.serviceRatio*100>=debt.danger?'bad':debt.serviceRatio*100>=debt.warn?'warn':'good',
        note:`Trả nợ bằng ${pctText(debt.serviceRatio)} thu nhập tháng (nên dưới ${debt.warn}%) · nợ/tài sản ${pctText(debt.toAssets,2)}.`},
      {view:'investments',tip:'tile.invest',icon:'trending-up',label:'Giá trị đầu tư',value:money(investValue),status:null,
        note:`Vàng, ngoại tệ theo giá hiện tại; chứng khoán, bất động sản theo số dư.${positions.length?` Lãi/lỗ chưa chốt ${signedMoney(Math.round(unrealized))}.`:''}`},
      {view:'budget',tip:'tile.budget',icon:'wallet-cards',label:budget?.scopeName?`Ngân sách ${budget.scopeName}`:'Ngân sách tháng này',value:budget&&budget.limit>0?`${Math.round(budget.percent)}%`:'—',cls:budget&&budget.percent>100?'neg':'',status:!budget||!(budget.limit>0)?'none':budget.percent>100?'bad':budget.percent>elapsed*100+10?'warn':'good',
        note:budget&&budget.limit>0?`${budget.scopeName?'Chi sinh hoạt đã chi':'Đã chi'} ${money(budget.spent)} / ${money(budget.limit)}.`:`Chưa đặt hạn mức${budget?` · ${budget.unbudgetedCount} ghi chép chưa gán ngân sách`:''}.`}
    ];
    const counts={good:0,warn:0,bad:0};for(const tile of tiles)if(tile.status in counts)counts[tile.status]++;
    const chip=status=>{if(!status)return '';const [label,icon]=HEALTH_STATUS[status];return `<em class="health-status ${status}"><i data-lucide="${icon}"></i>${label}</em>`};
    $('#healthOverview').innerHTML=`<div class="health-summary">${['good','warn','bad'].map(status=>`<span class="health-status ${status}"><i data-lucide="${HEALTH_STATUS[status][1]}"></i>${counts[status]} ${HEALTH_STATUS[status][0].toLowerCase()}</span>`).join('')}<small>Số liệu đến ${formatDay(health.asOf)} · đã bỏ giao dịch vay/nợ · chi phí sinh hoạt TB ${runway.window} tháng ${money(runway.livingCost)}/tháng</small></div>`
      +`<div class="health-tiles">${tiles.map(tile=>`<button type="button" class="health-tile" data-report-link="${tile.view}"><span class="health-tile-label"><i data-lucide="${tile.icon}"></i>${esc(tile.label)}${tip(tile.tip)}</span><div class="health-tile-value"><strong class="${tile.cls||''}">${tile.value}</strong>${chip(tile.status)}</div><small>${tile.note}</small>${tile.spark||''}<span class="health-tile-link">${esc(REPORT_VIEWS[tile.view].title)}<i data-lucide="arrow-right"></i></span></button>`).join('')}</div>`;
  }
  $('#healthInvestments').addEventListener('click',event=>{const link=event.target.closest('[data-page]');if(link){event.preventDefault();if(link.dataset.page==='invest')openInvestTab();else $(`#nav-${link.dataset.page}`).click();return}const button=event.target.closest('[data-health-pnl]');if(button)openPnlModal(button.dataset.healthPnl)});
  // ===== Cài đặt: mỗi mục là một phần tử của SETTINGS_SECTIONS, thêm mục mới chỉ cần thêm một dòng và một hàm vẽ =====
  const SETTINGS_SECTIONS=[
    {key:'categories',label:'Phân nhóm hạng mục chi',icon:'tags',load:async()=>{state.categoryGroupData=(await api('/category-groups')).data},render:()=>renderCategoryGroups()},
    {key:'budgets',label:'Ngân sách nhóm',icon:'wallet-cards',load:()=>loadBudgetSettings(),render:()=>renderBudgetSettings()},
    {key:'groups',label:'Nhóm hồ sơ',icon:'users',load:async()=>{state.groupSettings=(await api('/profile-groups')).data},render:()=>renderGroupSettings()},
    {key:'roles',label:'Vai trò hồ sơ',icon:'user-cog',load:async()=>{state.groupSettings=(await api('/profile-groups')).data},render:()=>renderProfileRoles()}
  ];
  const settingsSection=()=>SETTINGS_SECTIONS.find(item=>item.key===state.settingsSection)||SETTINGS_SECTIONS[0];
  function renderSettingsNav(){
    $('#settingsNav').innerHTML=SETTINGS_SECTIONS.map(item=>`<button type="button" class="settings-nav-item ${item.key===settingsSection().key?'active':''}" data-settings-section="${item.key}"><i data-lucide="${item.icon}"></i><span>${esc(item.label)}</span></button>`).join('');
    lucide.createIcons();
  }
  async function loadSettings(){
    const section=settingsSection();renderSettingsNav();
    $('#settingsContent').innerHTML='<div class="api-empty">Đang tải dữ liệu...</div>';
    try{await section.load();$('#settingsContent').innerHTML=section.render();lucide.createIcons()}
    catch(error){$('#settingsContent').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`;toast(error.message,true)}
  }
  $('#settingsNav').addEventListener('click',event=>{const item=event.target.closest('[data-settings-section]');if(!item||item.dataset.settingsSection===settingsSection().key)return;state.settingsSection=item.dataset.settingsSection;history.replaceState(null,'',`#settings-${state.settingsSection}`);loadSettings()});
  // Mục "Phân nhóm hạng mục chi": dùng chung cho mọi hồ sơ; chỉ nhóm "Chi phí sinh hoạt" được tính vào mẫu số của số tháng sống được.
  const groupLabel=key=>state.categoryGroupData?.groups.find(group=>group.key===key)?.label||key;
  const plainText=value=>String(value||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').trim();
  const categoryMatches=(searchText,group)=>{const filter=state.categoryFilter||{};return (!filter.query||searchText.includes(plainText(filter.query)))&&(!filter.group||group===filter.group)};
  const categoryCountText=(shown,total)=>shown===total?`${total} hạng mục`:`${shown}/${total} hạng mục`;
  function renderCategoryGroups(){
    const data=state.categoryGroupData;if(!data)return '';
    const filter=state.categoryFilter||(state.categoryFilter={query:'',group:''}),profiles=data.profiles,usageOf=(row,profileId)=>row.usage[profileId]?.amount||0;
    const totalOf=(group,profileId)=>data.rows.filter(row=>row.group===group.key).reduce((sum,row)=>sum+usageOf(row,profileId),0)+(group.key==='living'?data.uncategorized[profileId]||0:0);
    const summary=data.groups.filter(group=>group.key==='living'||profiles.some(profile=>totalOf(group,profile.id)>0));
    const hasUncategorized=profiles.some(profile=>data.uncategorized[profile.id]>0);
    const rowCells=row=>profiles.map(profile=>`<td class="num-col">${usageOf(row,profile.id)>0?money(usageOf(row,profile.id)):'<span class="muted">—</span>'}</td>`).join('');
    const rows=data.rows.map(row=>{const search=plainText(row.name),visible=categoryMatches(search,row.group);
      return `<tr data-category-row data-search="${esc(search)}" data-group="${row.group}" ${visible?'':'hidden'}><td>${esc(row.name)}${row.custom?'':' <small class="muted">mặc định</small>'}</td>${rowCells(row)}<td><select class="form-select compact" data-category-group="${esc(row.name)}">${data.groups.map(group=>`<option value="${group.key}" ${group.key===row.group?'selected':''}>${esc(group.label)}</option>`).join('')}</select></td></tr>`}).join('');
    const uncategorizedRow=hasUncategorized?`<tr data-category-row data-search="chua co hang muc" data-group="living" ${categoryMatches('chua co hang muc','living')?'':'hidden'}><td><i>(Chưa có hạng mục)</i></td>${profiles.map(profile=>`<td class="num-col">${data.uncategorized[profile.id]>0?money(data.uncategorized[profile.id]):'<span class="muted">—</span>'}</td>`).join('')}<td>${esc(groupLabel('living'))} <small class="muted">cố định</small></td></tr>`:'';
    const visibleCount=data.rows.filter(row=>categoryMatches(plainText(row.name),row.group)).length+(hasUncategorized&&categoryMatches('chua co hang muc','living')?1:0);
    return `<div class="settings-card"><div class="settings-card-head"><h2>Phân nhóm hạng mục chi</h2><p>Chỉ nhóm “Chi phí sinh hoạt” được tính vào chi phí sinh hoạt, tức mẫu số của số tháng sống được. Các nhóm khác (đầu tư, khấu hao, tài chính...) vẫn là chi tiêu nhưng không tính vào đó. Thiết lập này <b>dùng chung cho tất cả hồ sơ</b> (${profiles.map(profile=>esc(profile.name)).join(', ')}): mỗi hạng mục chỉ cần chọn nhóm một lần. Chi tiêu là trung bình mỗi tháng trong ${data.window} tháng gần nhất, tách theo từng hồ sơ.</p></div>
      <div class="health-table-wrap"><table class="invest-table category-summary"><thead><tr><th>Tổng theo nhóm (TB/tháng)</th>${profiles.map(profile=>`<th class="num-col">${esc(profile.name)}</th>`).join('')}</tr></thead><tbody>${summary.map(group=>`<tr class="${group.key==='living'?'is-living':''}"><td>${esc(group.label)}</td>${profiles.map(profile=>`<td class="num-col">${money(totalOf(group,profile.id))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="settings-toolbar"><input type="search" class="form-input compact" id="categorySearch" placeholder="Tìm hạng mục..." value="${esc(filter.query)}" autocomplete="off"><select class="form-select compact" id="categoryGroupFilter"><option value="">Tất cả nhóm</option>${data.groups.map(group=>`<option value="${group.key}" ${group.key===filter.group?'selected':''}>${esc(group.label)}</option>`).join('')}</select><span class="muted" id="categoryCount">${categoryCountText(visibleCount,data.rows.length+(hasUncategorized?1:0))}</span></div>
      <div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Hạng mục chi</th>${profiles.map(profile=>`<th class="num-col">${esc(profile.name)}</th>`).join('')}<th>Nhóm</th></tr></thead><tbody>${rows}${uncategorizedRow}</tbody></table></div>
      ${data.incomeOnly.length?`<p class="settings-note">Không liệt kê ${data.incomeOnly.length} hạng mục chỉ dùng cho khoản thu (không cần phân nhóm): ${data.incomeOnly.map(esc).join(', ')}.</p>`:''}
      ${data.errors.map(item=>`<p class="settings-note api-error">Không tải được hạng mục của hồ sơ ${esc(item.profile)}: ${esc(item.message)}</p>`).join('')}</div>`;
  }
  function applyCategoryFilter(){
    const rows=$$('#settingsContent [data-category-row]');let shown=0;
    rows.forEach(row=>{const visible=categoryMatches(row.dataset.search,row.dataset.group);row.hidden=!visible;if(visible)shown++});
    const count=$('#categoryCount');if(count)count.textContent=categoryCountText(shown,rows.length);
  }
  // ===== Cài đặt › Ngân sách nhóm (chủ): mỗi nhóm có bộ ngân sách riêng; Báo cáo › Ngân sách chỉ để xem =====
  const bsApi=path=>`${path}${path.includes('?')?'&':'?'}group=${encodeURIComponent(state.budgetSettingsGroup)}`;
  async function loadBudgetSettings(){
    const list=(await api('/group-budgets?all=1')).data;state.budgetSettings=list;
    const pick=list.groups.find(group=>group.id===state.budgetSettingsGroup)||list.groups.find(group=>group.id===list.currentId)||list.groups.find(group=>group.hasBudget)||list.groups[0];
    state.budgetSettingsGroup=pick?.id||'';
    state.budgetSettingsData=state.budgetSettingsGroup?(await api(`/group-budget?group=${encodeURIComponent(state.budgetSettingsGroup)}&month=${currentMonth()}`)).data:null;
  }
  const bsEdit=(item,step=100000,deletable=true)=>`<div class="bs-edit"><div class="amount-input"><input type="number" min="0" step="${step}" data-bs-input="${esc(item.scope)}" value="${item.limit||''}" placeholder="${item.suggested||0}"><span class="currency">đ</span></div><button type="button" class="btn-save compact-btn" data-bs-save="${esc(item.scope)}">Lưu</button>${item.suggested>0&&item.limit!==item.suggested?`<button type="button" class="btn-cancel compact-btn" data-bs-suggest="${esc(item.scope)}" data-amount="${item.suggested}" title="Chi bình quân 12 tháng đã bỏ tháng đột biến">Gợi ý ${money(item.suggested)}</button>`:''}${deletable&&item.limit>0?`<button type="button" class="btn-cancel compact-btn" data-bs-delete="${esc(item.scope)}">Bỏ</button>`:''}</div>`;
  const bsAverage=item=>item.average>0?`${money(Math.round(item.average))}${item.spike?`<small class="muted">đã bỏ ${monthShort(item.spike.month)} (${money(Math.round(item.spike.amount))})</small>`:''}`:'<span class="muted">—</span>';
  function renderBudgetSettings(){
    const list=state.budgetSettings;if(!list)return '';
    const data=state.budgetSettingsData,groupOptions=list.groups.map(group=>`<option value="${esc(group.id)}" ${group.id===state.budgetSettingsGroup?'selected':''}>${esc(group.name)}${group.hasBudget?'':' · chưa thiết lập'}</option>`).join('');
    const head=`<div class="settings-card"><div class="settings-card-head"><h2>Ngân sách nhóm</h2><p>Mỗi nhóm hồ sơ (ví dụ “Cả nhà”, “Boss + Quỹ đen”) có bộ ngân sách riêng, tính tự động từ chi sinh hoạt thật của các thành viên: <b>quỹ chung</b> theo tháng, <b>phần của từng thành viên</b>, từng <b>hạng mục</b> và <b>chi lớn một lần theo năm</b>. Quỹ chung là giới hạn thật; phần thành viên để biết ai đang dùng nhiều. Báo cáo › Ngân sách chỉ để xem tình hình.</p></div>${list.groups.length?`<div class="bs-toolbar"><label class="bs-group"><span>Nhóm</span><select class="form-select" data-bs-group>${groupOptions}</select></label>${data?`<span class="muted">Thành viên: ${data.memberLabels.map(esc).join(', ')}</span>`:''}<a href="#reports-budget" class="card-link" data-bs-report>Xem báo cáo ngân sách →</a></div>`:''}</div>`;
    if(!list.groups.length||!data)return head+'<div class="settings-card"><div class="api-empty">Chưa có nhóm nào. Tạo nhóm ở Cài đặt › Nhóm hồ sơ rồi quay lại đây.</div></div>';
    const living=data.living,over=data.allocated>living.limit&&living.limit>0;
    const livingCard=`<div class="settings-card"><div class="settings-card-head"><h2>Chi sinh hoạt theo tháng (quỹ chung)</h2><p>Hạn mức một tháng cho mọi chi sinh hoạt của nhóm. ${living.average>0?`Chi bình quân 12 tháng: <b>${money(Math.round(living.average))}</b>/tháng${living.spike?` (đã bỏ tháng đột biến ${monthShort(living.spike.month)} ${money(Math.round(living.spike.amount))})`:''}.`:'Chưa có dữ liệu 12 tháng.'} Tháng này đã chi ${money(living.spent)}${living.limit>0?` (${Math.round(living.percent)}%)`:''}.</p></div>${bsEdit(living,100000,false)}<div class="bs-actions"><button type="button" class="btn-save compact-btn" data-bs-reset title="Đặt quỹ chung, thành viên, hạng mục và chi lớn theo gợi ý; giữ ngưỡng, từ khóa và các hạng mục luôn tính tháng">Áp dụng gợi ý cho mọi mục</button>${data.hasBudget?'<button type="button" class="btn-cancel compact-btn" data-bs-clear>Xóa toàn bộ ngân sách của nhóm</button>':''}</div></div>`;
    const memberRows=data.members.map(item=>`<tr><td><b>${esc(item.label)}</b><small class="muted">${esc(item.profileName)}</small></td><td class="num-col">${bsAverage(item)}</td><td class="num-col">${money(item.spent)}</td><td>${bsEdit(item)}</td></tr>`).join('');
    const memberCard=`<div class="settings-card"><div class="settings-card-head"><h2>Phần của từng thành viên</h2><p>Mỗi hồ sơ con trong nhóm có hạn mức riêng cho chi sinh hoạt hằng tháng, nằm trong quỹ chung. ${data.allocated>0?`Đã phân bổ <b>${money(data.allocated)}</b> / ${money(living.limit)}${over?' <b class="neg">(vượt quỹ chung)</b>':` (còn ${money(living.limit-data.allocated)} chưa phân bổ)`}.`:'Chưa phân bổ cho ai: cảnh báo chỉ theo quỹ chung.'}</p></div><div class="health-table-wrap"><table class="invest-table bs-table"><thead><tr><th>Thành viên</th><th class="num-col">TB 12 tháng</th><th class="num-col">Tháng này</th><th>Hạn mức tháng</th></tr></thead><tbody>${memberRows}</tbody></table></div></div>`;
    const big=data.big,keywords=data.annualKeywords.map(word=>`<span class="gb-keyword">${esc(word)}<button type="button" data-bs-keyword-remove="${esc(word)}" title="Bỏ từ khóa">×</button></span>`).join('')||'<span class="muted">chưa có</span>';
    const bigCard=`<div class="settings-card"><div class="settings-card-head"><h2>Chi lớn một lần theo năm</h2><p>Khoản chi sinh hoạt từ <b>${money(data.threshold)}</b> trở lên, khớp từ khóa “chỉ chi một lần trong năm”, hoặc thuộc nhóm hạng mục Bảo hiểm (mọi số tiền), không tính vào ngân sách tháng mà theo dõi riêng theo năm. Năm ${big.year} đã chi ${money(big.spent)} (${big.count} khoản); 12 tháng gần nhất ${money(Math.round(big.average))}.</p></div><div class="bs-row"><span class="bs-label">Hạn mức cả năm</span>${bsEdit(big,1000000,false)}</div><div class="bs-row"><span class="bs-label">Ngưỡng chi lớn</span><div class="bs-edit"><div class="amount-input"><input type="number" min="1000000" step="1000000" data-bs-input="threshold" value="${data.threshold}"><span class="currency">đ</span></div><button type="button" class="btn-cancel compact-btn" data-bs-save="threshold">Lưu ngưỡng</button></div></div><div class="bs-row"><span class="bs-label">Từ khóa một lần/năm</span><div class="gb-keywords">${keywords}<span class="gb-keyword-add"><input type="text" id="bsKeywordInput" maxlength="60" placeholder="vd: giỗ, tất niên" autocomplete="off"><button type="button" class="btn-cancel compact-btn" data-bs-keyword-add>Thêm</button></span></div></div></div>`;
    const catRows=data.categories.filter(item=>item.limit>0||item.suggested>0||item.spent>0).map(item=>`<tr><td><b>${esc(item.name)}</b></td><td class="num-col">${bsAverage(item)}</td><td class="num-col">${money(item.spent)}</td><td>${bsEdit(item)}</td><td class="bs-flag"><label title="Bật: khoản lớn của hạng mục này vẫn tính vào ngân sách tháng, không tách sang Chi lớn một lần (ví dụ Con cái)"><input type="checkbox" data-bs-regular="${esc(item.name)}" ${item.regular?'checked':''}> Luôn tính tháng</label></td></tr>`).join('');
    const catCard=`<div class="settings-card"><div class="settings-card-head"><h2>Hạn mức từng hạng mục</h2><p>Hạng mục cha (Ăn uống, Hiếu hỉ, Con cái...). Chi bình quân đã bỏ tối đa một tháng đột biến mỗi hạng mục.</p></div><div class="health-table-wrap"><table class="invest-table bs-table"><thead><tr><th>Hạng mục</th><th class="num-col">TB 12 tháng</th><th class="num-col">Tháng này</th><th>Hạn mức tháng</th><th>Chi lớn</th></tr></thead><tbody>${catRows||'<tr><td colspan="5" class="api-empty">Chưa có dữ liệu chi sinh hoạt.</td></tr>'}</tbody></table></div></div>`;
    return head+livingCard+memberCard+bigCard+catCard;
  }
  async function budgetSettingsDone(message){
    toast(message);invalidateLoaded();await loadBudgetSettings();$('#settingsContent').innerHTML=renderBudgetSettings();lucide.createIcons();loadBudgetAlerts();
  }
  $('#settingsContent').addEventListener('click',async event=>{
    const link=event.target.closest('[data-bs-report]');if(link){event.preventDefault();state.budgetGroupId=state.budgetSettingsGroup;state.reportView='budget';$('#nav-reports').click();return}
    const el=event.target.closest('[data-bs-save],[data-bs-suggest],[data-bs-delete],[data-bs-reset],[data-bs-clear],[data-bs-keyword-add],[data-bs-keyword-remove]');if(!el||!state.budgetSettingsGroup)return;
    const put=(scope,amount)=>api(bsApi('/group-budget'),{method:'PUT',body:JSON.stringify({scope,amount})}),name=state.budgetSettings.groups.find(group=>group.id===state.budgetSettingsGroup)?.name||'nhóm';
    el.disabled=true;
    try{
      if(el.dataset.bsSave!==undefined){const scope=el.dataset.bsSave,amount=Number($(`[data-bs-input="${CSS.escape(scope)}"]`).value||0);await put(scope,amount);await budgetSettingsDone(amount>0?'Đã lưu.':'Đã bỏ hạn mức.')}
      else if(el.dataset.bsSuggest!==undefined){await put(el.dataset.bsSuggest,Number(el.dataset.amount));await budgetSettingsDone('Đã đặt theo gợi ý.')}
      else if(el.dataset.bsDelete!==undefined){await put(el.dataset.bsDelete,0);await budgetSettingsDone('Đã bỏ hạn mức.')}
      else if(el.dataset.bsReset!==undefined){if(state.budgetSettingsData.hasBudget&&!confirm(`Đặt lại mọi hạn mức của ${name} theo chi bình quân 12 tháng gần nhất? Các hạn mức đang đặt sẽ bị thay (ngưỡng, từ khóa và hạng mục luôn tính tháng được giữ).`)){el.disabled=false;return}await api(bsApi('/group-budget/reset'),{method:'POST',body:'{}'});await budgetSettingsDone('Đã đặt hạn mức theo chi bình quân 12 tháng.')}
      else if(el.dataset.bsClear!==undefined){if(!confirm(`Xóa toàn bộ ngân sách của ${name}? Bạn có thể đặt lại theo gợi ý bất cứ lúc nào.`)){el.disabled=false;return}await api(bsApi('/group-budget/clear'),{method:'POST',body:'{}'});await budgetSettingsDone('Đã xóa ngân sách của nhóm.')}
      else if(el.dataset.bsKeywordAdd!==undefined){const word=($('#bsKeywordInput').value||'').trim();if(!word){el.disabled=false;return}await put(`annual:${word}`,1);await budgetSettingsDone(`Đã thêm từ khóa “${word}”.`)}
      else if(el.dataset.bsKeywordRemove!==undefined){await put(`annual:${el.dataset.bsKeywordRemove}`,0);await budgetSettingsDone(`Đã bỏ từ khóa “${el.dataset.bsKeywordRemove}”.`)}
    }catch(error){toast(error.message,true);el.disabled=false}
  });
  $('#settingsContent').addEventListener('change',async event=>{
    const select=event.target.closest('[data-bs-group]');
    if(select){state.budgetSettingsGroup=select.value;try{await loadBudgetSettings();$('#settingsContent').innerHTML=renderBudgetSettings();lucide.createIcons()}catch(error){toast(error.message,true)}return}
    const toggle=event.target.closest('[data-bs-regular]');if(!toggle)return;
    toggle.disabled=true;
    try{await api(bsApi('/group-budget'),{method:'PUT',body:JSON.stringify({scope:`regular:${toggle.dataset.bsRegular}`,amount:toggle.checked?1:0})});await budgetSettingsDone(toggle.checked?`${toggle.dataset.bsRegular}: khoản lớn vẫn tính vào ngân sách tháng.`:`${toggle.dataset.bsRegular}: khoản lớn sẽ tách sang Chi lớn một lần.`)}
    catch(error){toast(error.message,true);toggle.checked=!toggle.checked;toggle.disabled=false}
  });
  // Mục "Nhóm hồ sơ" và "Vai trò hồ sơ" (chỉ chủ): nhóm là hồ sơ tổng hợp chỉ xem, gộp số liệu từ các hồ sơ thành viên; vai trò quyết định nhãn, nơi nhận Góp vốn và cặp quỹ riêng ↔ chủ quỹ.
  const GROUP_MODES={
    all:['Chỉ người vào được TẤT CẢ hồ sơ thành viên','Chỉ ai đăng nhập vào được cả các hồ sơ thành viên mới xem được nhóm. Mỗi người vợ/chồng chỉ vào được hồ sơ của mình nên thường chỉ chủ xem được; chọn mục dưới nếu muốn vợ xem cả nhóm.'],
    any:['Người vào được ÍT NHẤT MỘT hồ sơ thành viên','Ai vào được một hồ sơ thành viên cũng xem được cả nhóm (chỉ đọc), gồm cả phần của các thành viên khác. Ví dụ vợ xem "Cả nhà" gồm cả phần của chồng.'],
    members:['Như trên, và xem được TỪNG hồ sơ thành viên khác','Ngoài cả nhóm, ai vào được một hồ sơ thành viên còn chọn xem riêng từng hồ sơ thành viên khác trong nhóm (chỉ đọc, ghi chép vẫn ở hồ sơ của mình). Hồ sơ quỹ riêng như Quỹ đen không bao giờ được chia sẻ kiểu này.'],
    viewers:['Chỉ những email chỉ định','Chỉ đúng các email được chọn xem được nhóm, kể cả chủ nếu không có trong danh sách.']
  };
  function groupUsers(data){const users=new Map();for(const profile of data.profiles)if(profile.email){const user=users.get(profile.email)||{email:profile.email,owner:false,names:[]};user.owner=user.owner||profile.owner;user.names.push(profile.name);users.set(profile.email,user)}return [...users.values()]}
  function groupCard(group,data,users){
    const key=group.id||'new',known=new Set(users.map(user=>user.email)),extra=group.viewers.filter(email=>!known.has(email));
    return `<div class="group-card" data-group-card="${esc(key)}">
      <div class="form-row"><label>Tên nhóm</label><input class="form-input" data-group-name maxlength="60" value="${esc(group.name)}" placeholder="Ví dụ: Cả nhà"></div>
      <div class="form-row"><label>Hồ sơ thành viên <small class="muted">(gộp số liệu, chỉ xem)</small></label><div class="check-list">${data.profiles.map(profile=>`<label class="check-row"><input type="checkbox" data-group-member value="${esc(profile.id)}" ${group.members.includes(profile.id)?'checked':''}> ${esc(profile.name)}${profile.contributor?` <small class="muted">· ${esc(profile.contributor)}</small>`:''}${profile.fund?' <small class="muted">· quỹ riêng</small>':''}</label>`).join('')}</div></div>
      <div class="form-row"><label>Ai xem được nhóm này</label>${Object.entries(GROUP_MODES).map(([mode,[label,hint]])=>`<label class="check-row group-mode"><input type="radio" name="group-mode-${esc(key)}" data-group-mode value="${mode}" ${group.mode===mode?'checked':''}><span><b>${label}</b><small class="muted"> ${hint}</small></span></label>`).join('')}</div>
      <div class="form-row group-viewers" ${group.mode==='viewers'?'':'hidden'}><label>Email được xem</label><div class="check-list">${users.map(user=>`<label class="check-row"><input type="checkbox" data-group-viewer value="${esc(user.email)}" ${group.viewers.includes(user.email)?'checked':''}> ${esc(user.email)} <small class="muted">· ${user.owner?'chủ · ':''}${user.names.map(esc).join(', ')}</small></label>`).join('')}</div><input class="form-input" data-group-extra placeholder="Email khác (cách nhau bằng dấu phẩy)" value="${esc(extra.join(', '))}" autocomplete="off"></div>
      <div class="group-actions"><button type="button" class="btn-save" data-group-save="${esc(key)}"><i data-lucide="save"></i> ${group.id?'Lưu thay đổi':'Tạo nhóm'}</button>${group.id?`<button type="button" class="btn-cancel" data-group-delete="${esc(group.id)}"><i data-lucide="trash-2"></i> Xóa nhóm</button>`:'<button type="button" class="btn-cancel" data-group-cancel>Hủy</button>'}</div>
    </div>`;
  }
  function renderGroupSettings(){
    const data=state.groupSettings;if(!data)return '';
    const users=groupUsers(data),cards=data.groups.map(group=>groupCard(group,data,users));
    if(state.groupDraft)cards.push(groupCard({id:'',name:'',members:[],mode:'all',viewers:[]},data,users));
    return `<div class="settings-card"><div class="settings-card-head"><h2>Nhóm hồ sơ</h2><p>Nhóm là một “hồ sơ tổng hợp” chỉ để xem: gộp tài khoản, giao dịch và báo cáo của các hồ sơ thành viên, hiện trong menu hồ sơ cạnh các hồ sơ thường. Mỗi nhóm có một chế độ xem để quyết định ai nhìn thấy nó. Thay đổi có hiệu lực ngay và chỉ chủ mới chỉnh được.</p></div>${cards.join('')||'<div class="api-empty">Chưa có nhóm nào.</div>'}${state.groupDraft?'':'<div><button type="button" class="btn-save" data-group-add><i data-lucide="plus"></i> Thêm nhóm</button></div>'}</div>`;
  }
  function renderProfileRoles(){
    const data=state.groupSettings;if(!data)return '';
    const rows=data.profiles.map(profile=>{
      const role=profile.fund?'fund':profile.common?'common':'personal',owners=data.profiles.filter(item=>item.id!==profile.id&&!item.fund);
      return `<tr data-role-row="${esc(profile.id)}"><td><b>${esc(profile.name)}</b><small class="muted">${profile.email?`${esc(profile.email)}${profile.owner?' · chủ':''}`:'Chưa xác định user Firefly'}</small></td>
        <td><input class="form-input compact" data-role-contributor maxlength="30" value="${esc(profile.contributor)}" placeholder="Boss, Madam…"></td>
        <td><select class="form-select compact" data-role-kind><option value="personal" ${role==='personal'?'selected':''}>Cá nhân</option><option value="common" ${role==='common'?'selected':''}>Chung (nhận Góp vốn)</option><option value="fund" ${role==='fund'?'selected':''}>Quỹ riêng</option></select></td>
        <td><select class="form-select compact" data-role-owner ${role==='fund'?'':'hidden'}>${owners.map(item=>`<option value="${esc(item.id)}" ${item.id===profile.fundOwner?'selected':''}>${esc(item.name)}</option>`).join('')}</select></td>
        <td><button type="button" class="btn-save compact-btn" data-role-save="${esc(profile.id)}"><i data-lucide="save"></i> Lưu</button></td></tr>`;
    }).join('');
    return `<div class="settings-card"><div class="settings-card-head"><h2>Vai trò hồ sơ</h2><p><b>Tên hiển thị</b> là nhãn người góp trên tài khoản và giao dịch của nhóm. <b>Chung của gia đình</b> là hồ sơ nhận Góp vốn từ các hồ sơ cá nhân. <b>Quỹ riêng</b> là hồ sơ tiền riêng gắn với một chủ quỹ: chỉ cặp này chuyển nội bộ cho nhau (nút Chuyển nội bộ, Cân bằng, tiểu khoản). Ai thấy hồ sơ nào do user Firefly giữ token của hồ sơ đó quyết định.</p></div>
      <div class="health-table-wrap"><table class="invest-table roles-table"><thead><tr><th>Hồ sơ · user Firefly</th><th>Tên hiển thị</th><th>Vai trò</th><th>Chủ quỹ</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }
  async function afterGroupSettingsSaved(message){
    const before=state.currentProfileId;toast(message);invalidateLoaded();
    await loadProfiles();await loadSettings();
    if(before!==state.currentProfileId)await load(true);
  }
  $('#settingsContent').addEventListener('click',async event=>{
    const add=event.target.closest('[data-group-add]'),cancel=event.target.closest('[data-group-cancel]'),save=event.target.closest('[data-group-save]'),del=event.target.closest('[data-group-delete]'),role=event.target.closest('[data-role-save]');
    if(add){state.groupDraft=true;$('#settingsContent').innerHTML=renderGroupSettings();lucide.createIcons();return}
    if(cancel){state.groupDraft=false;$('#settingsContent').innerHTML=renderGroupSettings();lucide.createIcons();return}
    if(save){
      const key=save.dataset.groupSave,card=$$('[data-group-card]').find(item=>item.dataset.groupCard===key);if(!card)return;
      const mode=$('[data-group-mode]:checked',card)?.value||'all',viewers=mode==='viewers'?[...$$('[data-group-viewer]:checked',card).map(item=>item.value),...$('[data-group-extra]',card).value.split(/[,;\s]+/).filter(Boolean)]:[];
      const payload={name:$('[data-group-name]',card).value,members:$$('[data-group-member]:checked',card).map(item=>item.value),mode,viewers};
      save.disabled=true;
      try{await api(key==='new'?'/profile-groups':`/profile-groups/${encodeURIComponent(key)}`,{method:key==='new'?'POST':'PUT',body:JSON.stringify(payload)});state.groupDraft=false;await afterGroupSettingsSaved(key==='new'?'Đã tạo nhóm.':'Đã lưu nhóm.')}
      catch(error){toast(error.message,true);save.disabled=false}
      return;
    }
    if(del){
      const group=state.groupSettings.groups.find(item=>item.id===del.dataset.groupDelete);
      if(!group||!confirm(`Xóa nhóm “${group.name}”? Chỉ xóa cách xem tổng hợp, không xóa hồ sơ hay dữ liệu thành viên.`))return;
      del.disabled=true;
      try{await api(`/profile-groups/${encodeURIComponent(group.id)}`,{method:'DELETE'});await afterGroupSettingsSaved('Đã xóa nhóm.')}
      catch(error){toast(error.message,true);del.disabled=false}
      return;
    }
    if(role){
      const row=$$('[data-role-row]').find(item=>item.dataset.roleRow===role.dataset.roleSave);if(!row)return;
      const payload={contributor:$('[data-role-contributor]',row).value,role:$('[data-role-kind]',row).value,fundOwner:$('[data-role-owner]',row).value};
      role.disabled=true;
      try{await api(`/profile-roles/${encodeURIComponent(role.dataset.roleSave)}`,{method:'PUT',body:JSON.stringify(payload)});await afterGroupSettingsSaved('Đã lưu vai trò hồ sơ.')}
      catch(error){toast(error.message,true);role.disabled=false}
    }
  });
  $('#settingsContent').addEventListener('change',event=>{
    const mode=event.target.closest('[data-group-mode]');if(mode){const card=mode.closest('[data-group-card]');$('.group-viewers',card).hidden=mode.value!=='viewers';return}
    const kind=event.target.closest('[data-role-kind]');if(kind){$('[data-role-owner]',kind.closest('tr')).hidden=kind.value!=='fund'}
  });
  $('#settingsContent').addEventListener('input',event=>{if(event.target.id!=='categorySearch')return;state.categoryFilter.query=event.target.value;applyCategoryFilter()});
  $('#settingsContent').addEventListener('change',async event=>{
    if(event.target.id==='categoryGroupFilter'){state.categoryFilter.group=event.target.value;applyCategoryFilter();return}
    const select=event.target.closest('[data-category-group]');if(!select)return;
    const row=state.categoryGroupData.rows.find(item=>item.name===select.dataset.categoryGroup);if(!row)return;
    select.disabled=true;
    try{await api('/category-groups',{method:'PUT',body:JSON.stringify({category:row.name,group:select.value})});row.group=select.value;row.custom=true;invalidateLoaded();$('#settingsContent').innerHTML=renderCategoryGroups();lucide.createIcons();toast(`Đã chuyển “${row.name}” sang nhóm ${groupLabel(select.value)} (áp dụng cho mọi hồ sơ).`)}
    catch(error){toast(error.message,true);select.disabled=false}
  });
  // Thẻ ở Trang chủ mở báo cáo con tương ứng.
  $('#healthOverview').addEventListener('click',event=>{const link=event.target.closest('[data-report-link]');if(!link)return;event.preventDefault();state.reportView=link.dataset.reportLink;$('#nav-reports').click();$('.pages')?.scrollTo?.({top:0})});
  $('#page-reports').addEventListener('click',event=>{const report=event.target.closest('[data-report-link]');if(report){event.preventDefault();openReportView(report.dataset.reportLink);$('.pages')?.scrollTo?.({top:0});return}const link=event.target.closest('[data-open-settings]');if(!link)return;event.preventDefault();state.settingsSection=link.dataset.openSettings;$('#nav-settings').click()});
  // ===== Đầu tư: vàng, chứng khoán, ngoại tệ =====
  const investKindLabels={gold:'Đầu tư · Vàng',securities:'Đầu tư · Chứng khoán',forex:'Đầu tư · Ngoại tệ',realEstate:'Đầu tư · Bất động sản'};
  const numberText=(value,digits=4)=>Number(value).toLocaleString('vi-VN',{maximumFractionDigits:digits});
  const investTotal=(items,pick)=>items.reduce((total,item)=>total+(Number(pick(item))||0),0);
  const investPnlText=(value,percent=null)=>value===null||value===undefined?'<span class="muted">—</span>':`<span class="${value<0?'neg':'pos'}">${signedMoney(Math.round(value))}${percent===null?'':` (${percent>0?'+':''}${numberText(percent,1)}%)`}</span>`;
  function investQuantityText(kind,quantity,key){return kind==='gold'?`${numberText(quantity)} lượng (${numberText(quantity*10)} chỉ)`:`${numberText(quantity,2)} ${key}`}
  const investMenu=(id,name)=>`<div class="account-action-menu invest-menu"><button type="button" class="account-menu-trigger" data-invest-menu title="Tùy chọn"><i data-lucide="more-vertical"></i></button><div class="account-menu-popover"><button type="button" data-invest-action="edit-account" data-id="${id}" data-name="${esc(name)}"><i data-lucide="pencil"></i>Chỉnh tài khoản</button><button type="button" data-invest-action="unset" data-id="${id}" data-name="${esc(name)}"><i data-lucide="undo-2"></i>Gỡ khỏi nhóm đầu tư</button><button type="button" class="danger" data-invest-action="delete-account" data-id="${id}" data-name="${esc(name)}"><i data-lucide="trash-2"></i>Xóa tài khoản</button></div></div>`;
  const investPosition=id=>state.invest&&[...state.invest.holdings.gold,...state.invest.holdings.forex].find(item=>String(item.id)===String(id));
  const investSecurity=id=>state.invest&&[...state.invest.holdings.securities,...state.invest.holdings.realEstate].find(item=>String(item.id)===String(id));
  // Danh sách gọn ở tab Đầu tư; bấm vào thẻ để vào trang chi tiết riêng của tài khoản.
  const investIconName={gold:'coins',securities:'line-chart',forex:'banknote',realEstate:'building-2'},securityLike=item=>['securities','realEstate'].includes(item.kind);
  const investReturnText=percent=>percent===null||percent===undefined?'—':`<span class="${percent<0?'neg':'pos'}">${percent>0?'+':''}${numberText(percent,1)}%</span>`;
  const investKindText=item=>item.kind==='securities'?'Chứng khoán':item.kind==='realEstate'?'Bất động sản':item.kind==='gold'?'Vàng':`Ngoại tệ ${esc(item.defaultKey)}`;
  function investListCard(item){
    const sec=securityLike(item),land=item.kind==='realEstate',latest=sec&&!land?item.years[0]:null,held=!sec&&item.quantity>1e-6,value=sec?item.balance:(item.value===null?item.cost:item.value);
    const stats=land?[['Lãi/lỗ đã hạch toán',item.entries.length?investPnlText(item.totalProfit):'—'],['Trạng thái',item.entries.length?'Đã có lãi/lỗ':'Chờ bán']]:sec?[['Tổng lãi/lỗ đã hạch toán',investPnlText(item.totalProfit)],[`Lợi suất${latest?` ${latest.year}`:''}`,investReturnText(latest?latest.returnPct:null)]]:[['Đang giữ',held?investQuantityText(item.kind,item.quantity,item.defaultKey):'—'],['Lãi/lỗ chưa chốt',investPnlText(item.unrealized,item.unrealizedPct)]];
    return `<div class="invest-card compact" role="button" tabindex="0" data-invest-action="open-detail" data-id="${item.id}"><div class="invest-card-head"><span class="invest-icon ${item.kind}"><i data-lucide="${investIconName[item.kind]}"></i></span><div class="invest-card-title"><b>${esc(item.name)}</b><small>${investKindText(item)}${!sec&&!item.configured?' · chưa thiết lập vị thế':''}</small></div><div class="invest-value"><strong>${money(value)}</strong><small>${land?'giá vốn sổ sách':sec?'giá trị tài khoản':item.value===null?'giá vốn':'giá trị hiện tại'}</small></div><i class="invest-chevron" data-lucide="chevron-right"></i></div><div class="invest-mini-stats">${stats.map(([name,html])=>`<div><span>${name}</span><b>${html}</b></div>`).join('')}</div></div>`;
  }
  const investMetric=(label,html,note='')=>`<div class="report-metric"><span>${label}</span><strong>${html}</strong><small>${note}</small></div>`;
  const investRowDelete=(action,id,extra)=>`<button type="button" class="invest-row-del" data-invest-action="${action}" data-id="${id}" ${extra} title="Xóa giao dịch này"><i data-lucide="trash-2"></i></button>`;
  function investPositionDetail(item){
    const gold=item.kind==='gold',unit=gold?'lượng':item.defaultKey,held=item.quantity>1e-6;
    const metrics=[investMetric('Giá trị hiện tại',money(item.value===null?item.cost:item.value),item.value===null?'Chưa có giá hiện tại, đang hiện giá vốn':`${money(item.price)}/${unit}${item.unallocated>1000?` · gồm ${money(item.unallocated)} chưa có số lượng`:''}`),investMetric('Giá vốn',money(item.cost),item.avgPrice===null?'Chưa có vị thế':`Bình quân ${money(item.avgPrice)}/${unit}`),investMetric('Lãi/lỗ chưa chốt',investPnlText(item.unrealized,item.unrealizedPct),'So với giá hiện tại'),investMetric('Lãi/lỗ đã chốt',investPnlText(item.realized||null),'Cộng dồn các lần bán')].join('');
    const actions=`<div class="invest-actions"><button type="button" class="btn-save" data-invest-action="buy" data-id="${item.id}"><i data-lucide="plus"></i> Mua thêm</button><button type="button" class="btn-save-outline" data-invest-action="sell" data-id="${item.id}" ${held?'':'disabled'}><i data-lucide="minus"></i> Bán bớt</button><button type="button" class="btn-save-outline" data-invest-action="gift" data-id="${item.id}" title="Vàng hoặc ngoại tệ được tặng: ghi số lượng, tính giá vốn theo giá trị lúc nhận, ghi thu nhập Được cho/tặng"><i data-lucide="gift"></i> Nhận tặng</button><button type="button" class="health-link-btn" data-invest-action="setup" data-id="${item.id}"><i data-lucide="sliders-horizontal"></i> ${item.configured?'Sửa vị thế ban đầu':'Thiết lập vị thế'}</button></div>`;
    const diff=item.unallocated>1000?`<p class="health-note">Trong số dư ${money(item.balance)} có <b>${money(item.unallocated)}</b> chưa có số lượng đứng sau (số dư đầu kỳ hoặc giao dịch ghi tay không qua nút Mua/Bán). Khoản này <b>không bị mất</b>: vẫn nằm trong giá trị hiện tại, tài sản ròng và số dư Firefly, chỉ là chưa tính lãi/lỗ. Biết số lượng thì vào “Sửa vị thế ban đầu”, nhập lại tổng số lượng và tổng giá vốn.</p>`:item.bookDiff<-1000?`<p class="health-note">Số dư Firefly ${money(item.balance)} nhỏ hơn giá vốn trong sổ vị thế ${money(-item.bookDiff)}. Hãy kiểm tra lại các lần mua/bán hoặc vị thế ban đầu.</p>`:'';
    const lots=item.lots.length?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>${gold?'Loại vàng':'Ngoại tệ'}</th><th class="num-col">Số lượng</th><th class="num-col">Giá vốn</th><th class="num-col">Vốn bình quân</th><th class="num-col">Chưa chốt</th><th class="num-col">Đã chốt</th></tr></thead><tbody>${item.lots.map(lot=>`<tr><td>${esc(lot.key)}</td><td class="num-col">${numberText(lot.quantity)}${gold?' lượng':''}</td><td class="num-col">${money(lot.cost)}</td><td class="num-col">${lot.avgPrice===null?'—':money(lot.avgPrice)}</td><td class="num-col">${investPnlText(lot.unrealized)}</td><td class="num-col">${investPnlText(lot.realized||null)}</td></tr>`).join('')}${item.unallocated>1000?`<tr><td>Chưa có số lượng</td><td class="num-col">—</td><td class="num-col">${money(item.unallocated)}</td><td class="num-col">—</td><td class="num-col">—</td><td class="num-col">—</td></tr>`:''}</tbody></table></div>`:'<div class="api-empty">Chưa có vị thế. Bấm “Thiết lập vị thế” hoặc “Mua thêm”.</div>';
    const history=item.trades.length?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày</th><th>Giao dịch</th><th class="num-col">Số lượng</th><th class="num-col">Giá/${unit}</th><th class="num-col">Thành tiền</th><th class="num-col">Lãi/lỗ chốt</th><th></th></tr></thead><tbody>${item.trades.map(trade=>`<tr class="invest-row-link" data-invest-action="open-txn" data-id="${item.id}" data-txn="${trade.id}" title="Xem trong Ghi chép thu chi"><td>${formatDay(trade.date)}</td><td>${trade.gift?'Nhận tặng':trade.side==='buy'?'Mua':'Bán'}${gold?` ${esc(trade.type)}`:''}</td><td class="num-col">${numberText(trade.qty)}${gold?' lượng':''}</td><td class="num-col">${money(trade.price)}</td><td class="num-col">${money(trade.amount)}</td><td class="num-col">${trade.profit===null?'—':investPnlText(trade.profit)}</td><td class="num-col">${investRowDelete('delete-trade',item.id,`data-trade="${trade.id}"`)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="api-empty">Chưa có lần mua/bán nào.</div>';
    return `<div class="report-metric-grid">${metrics}</div>${actions}${diff}<section class="invest-detail-section"><h3>Vị thế đang giữ</h3>${lots}</section><section class="invest-detail-section"><h3>Lịch sử mua/bán <small>bấm một dòng để xem trong Ghi chép thu chi</small></h3>${history}</section>`;
  }
  // Trang chi tiết một bất động sản: giá vốn, vốn góp theo người, thu/chi gắn thẻ và toàn bộ lịch sử.
  function investLandDetail(item){
    const ledger=item.ledger||[],flows=item.flows||[],abs=value=>Math.abs(Number(value)||0),sumOf=(rows,pick)=>rows.reduce((total,row)=>total+pick(row),0);
    const invested=sumOf(ledger.filter(row=>row.kind==='invest'),row=>abs(row.amount)),returned=sumOf(ledger.filter(row=>row.kind==='return'),row=>abs(row.amount));
    const income=sumOf(ledger.filter(row=>row.kind==='income'),row=>abs(row.amount))+sumOf(flows.filter(row=>row.type==='deposit'),row=>row.amount),expense=sumOf(ledger.filter(row=>row.kind==='expense'),row=>abs(row.amount))+sumOf(flows.filter(row=>row.type==='withdrawal'),row=>row.amount);
    const booked=item.entries.length>0;
    const metrics=[investMetric('Giá vốn sổ sách',money(item.balance),'Vốn đã góp và đầu tư thêm, trừ tiền thu về'),investMetric('Đã góp / đầu tư thêm',invested?money(invested):'—','Gồm Góp vốn của từng người'),investMetric('Đã thu tiền về',returned?money(returned):'—','Tiền bán hoặc rút vốn'),investMetric('Thu từ bất động sản',income?`<span class="pos">${money(income)}</span>`:'—','Tiền thuê, hoàn phí...'),investMetric('Chi cho bất động sản',expense?`<span class="neg">${money(expense)}</span>`:'—','Phí, thuế, sửa chữa: chi phí sinh hoạt, không vào giá vốn'),investMetric('Lãi/lỗ đã hạch toán',booked?investPnlText(item.totalProfit):'—',booked?`${item.years.length} năm có hạch toán`:'Chưa bán nên chưa có lãi/lỗ'),investMetric('Thu − chi',income||expense?investPnlText(income-expense):'—','Chưa tính lãi/lỗ khi bán')].join('');
    const actions=`<div class="invest-actions"><button type="button" class="btn-save" data-invest-action="cash-in" data-id="${item.id}"><i data-lucide="plus"></i> Đầu tư thêm</button><button type="button" class="btn-save-outline" data-invest-action="cash-out" data-id="${item.id}"><i data-lucide="minus"></i> Thu tiền về</button><button type="button" class="health-link-btn" data-invest-action="pnl" data-id="${item.id}"><i data-lucide="calculator"></i> Hạch toán lãi/lỗ</button><button type="button" class="health-link-btn" data-invest-action="property-income" data-id="${item.id}"><i data-lucide="arrow-down-left"></i> Ghi thu</button><button type="button" class="health-link-btn" data-invest-action="property-expense" data-id="${item.id}"><i data-lucide="arrow-up-right"></i> Ghi chi</button></div>`;
    const people=Object.entries(item.contributors||{}).sort((a,b)=>b[1]-a[1]),peopleTotal=sumOf(people,([,value])=>value);
    const contributors=people.length?`<section class="invest-detail-section"><h3>Ai đã góp vốn <small>theo Góp vốn và nguồn tiền chuyển vào</small></h3><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Người góp</th><th class="num-col">Số tiền</th><th class="num-col">Tỷ lệ</th></tr></thead><tbody>${people.map(([who,value])=>`<tr><td><span class="member-chip" data-member="${esc(who)}">${esc(who)}</span></td><td class="num-col">${money(value)}</td><td class="num-col">${item.balance>0?numberText(value/item.balance*100,1)+'%':'—'}</td></tr>`).join('')}${item.balance-peopleTotal>0?`<tr><td>Chưa rõ nguồn</td><td class="num-col">${money(item.balance-peopleTotal)}</td><td class="num-col">${item.balance>0?numberText((item.balance-peopleTotal)/item.balance*100,1)+'%':'—'}</td></tr>`:''}</tbody></table></div></section>`:'';
    const kindLabel={invest:'Góp vốn / đầu tư thêm',return:'Thu tiền về',pnl:'Hạch toán lãi/lỗ',income:'Thu',expense:'Chi'};
    const history=[...ledger.map(row=>({date:row.date,label:kindLabel[row.kind],detail:`${row.kind==='invest'&&row.counterpart?`${row.counterpart} góp`:row.counterpart}${row.description?` · ${row.description}`:''}`.replace(/^ · /,''),amount:row.amount,chip:'',link:true,txn:row.id,deletable:row.type==='transfer'||row.kind==='pnl'})),...flows.map(row=>({date:row.date,label:row.type==='deposit'?'Thu':'Chi',detail:`${row.description}${row.category?` · ${row.category}`:''}`,amount:row.type==='deposit'?row.amount:-row.amount,chip:memberChip({profileLabel:row.profileLabel}),link:false,txn:row.id,deletable:false}))].sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    const table=history.length?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày</th><th>Loại</th><th>Nội dung</th><th class="num-col">Số tiền</th><th></th></tr></thead><tbody>${history.slice(0,60).map(row=>`<tr class="${row.link?'invest-row-link':''}" ${row.link?`data-invest-action="open-txn" data-id="${item.id}" data-txn="${row.txn}" title="Xem trong Ghi chép thu chi"`:''}><td>${formatDay(row.date)}</td><td>${esc(row.label)}</td><td>${esc(row.detail)}${row.chip}</td><td class="num-col">${investPnlText(row.amount)}</td><td class="num-col">${row.deletable?investRowDelete('delete-entry',item.id,`data-entry="${row.txn}"`):''}</td></tr>`).join('')}</tbody></table></div>${history.length>60?`<p class="settings-note">Hiện 60 dòng mới nhất trên ${history.length} dòng.</p>`:''}`:'<div class="api-empty">Chưa có giao dịch.</div>';
    const years=item.years.length?`<section class="invest-detail-section"><h3>Lãi/lỗ theo năm</h3><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Năm</th><th class="num-col">Lãi/lỗ đã hạch toán</th></tr></thead><tbody>${item.years.map(year=>`<tr><td>${year.year}</td><td class="num-col">${investPnlText(year.profit)}</td></tr>`).join('')}</tbody></table></div></section>`:'';
    return `<div class="report-metric-grid">${metrics}</div>${actions}${contributors}<section class="invest-detail-section"><h3>Lịch sử đầu tư, thu chi <small>bấm một dòng góp vốn hoặc chuyển khoản để xem trong Ghi chép thu chi</small></h3>${table}</section>${years}`;
  }
  function investSecurityDetail(item){
    const latest=item.years[0],land=item.kind==='realEstate';
    const metrics=(land?[investMetric('Giá vốn sổ sách',money(item.balance),'Theo số dư trong Firefly (gồm các lần đầu tư thêm)'),investMetric('Lãi/lỗ đã hạch toán',item.entries.length?investPnlText(item.totalProfit):'—',item.entries.length?`${item.years.length} năm có hạch toán`:'Chưa bán nên chưa có lãi/lỗ'),investMetric('Trạng thái',item.entries.length?'Đã có lãi/lỗ':'Chờ bán','Khi bán: hạch toán lãi/lỗ rồi thu tiền về')]:[investMetric('Giá trị tài khoản',money(item.balance),'Theo số dư trong Firefly'),investMetric('Tổng lãi/lỗ đã hạch toán',investPnlText(item.totalProfit),`${item.years.length} năm có hạch toán`),investMetric(`Lợi suất${latest?` năm ${latest.year}`:''}`,investReturnText(latest?latest.returnPct:null),'Lãi/lỗ ÷ số dư bình quân năm'),investMetric('Năm chưa hạch toán',item.pendingYear||'—','Lãi/lỗ ghi vào cuối năm')]).join('');
    const actions=`<div class="invest-actions"><button type="button" class="btn-save" data-invest-action="cash-in" data-id="${item.id}"><i data-lucide="plus"></i> ${land?'Đầu tư thêm':'Nạp tiền'}</button><button type="button" class="btn-save-outline" data-invest-action="cash-out" data-id="${item.id}"><i data-lucide="minus"></i> ${land?'Thu tiền về':'Rút tiền'}</button><button type="button" class="health-link-btn" data-invest-action="pnl" data-id="${item.id}"><i data-lucide="calculator"></i> Hạch toán lãi/lỗ</button></div>`;
    const years=item.years.length?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Năm</th><th class="num-col">Lãi/lỗ đã hạch toán</th>${land?'':'<th class="num-col">Số dư bình quân</th><th class="num-col">Lợi suất</th>'}</tr></thead><tbody>${item.years.map(year=>`<tr><td>${year.year}</td><td class="num-col">${investPnlText(year.profit)}</td>${land?'':`<td class="num-col">${money(year.averageBalance)}</td><td class="num-col">${investReturnText(year.returnPct)}</td>`}</tr>`).join('')}</tbody></table></div>`:'<div class="api-empty">Chưa hạch toán lãi/lỗ lần nào.</div>';
    const rows=(list,label)=>list.length?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày</th><th>${label}</th><th class="num-col">Số tiền</th><th></th></tr></thead><tbody>${list.map(entry=>`<tr class="invest-row-link" data-invest-action="open-txn" data-id="${item.id}" data-txn="${entry.id}" title="Xem trong Ghi chép thu chi"><td>${formatDay(entry.date)}</td><td>${entry.counterpart!==undefined?`${entry.amount>0?(land?'Đầu tư từ':'Nạp từ'):(land?'Thu về':'Rút về')} ${esc(entry.counterpart)}${entry.description?` · ${esc(entry.description)}`:''}`:esc(entry.description)}</td><td class="num-col">${investPnlText(entry.amount)}</td><td class="num-col">${investRowDelete('delete-entry',item.id,`data-entry="${entry.id}"`)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="api-empty">Chưa có giao dịch.</div>';
    return `<div class="report-metric-grid">${metrics}</div>${actions}<section class="invest-detail-section"><h3>Lãi/lỗ theo năm</h3>${years}</section><section class="invest-detail-section"><h3>${land?'Đầu tư thêm / thu tiền về':'Nạp/rút tiền gần đây'} <small>10 lần gần nhất · bấm một dòng để xem trong Ghi chép thu chi</small></h3>${rows(item.moves.slice(0,10),'Nội dung')}</section><section class="invest-detail-section"><h3>Lãi/lỗ đã hạch toán gần đây <small>bấm một dòng để xem trong Ghi chép thu chi</small></h3>${rows(item.entries.slice(0,10),'Nội dung')}</section>`;
  }
  function renderInvestDetail(){
    const data=state.invest,box=$('#investDetail');
    if(!state.investDetailId||!data){box.hidden=true;$('#investContent').hidden=false;return}
    const item=investPosition(state.investDetailId)||investSecurity(state.investDetailId);
    if(!item){showInvestList();return}
    $('#investContent').hidden=true;box.hidden=false;
    box.innerHTML=`<div class="invest-detail-head"><button type="button" class="health-link-btn" data-invest-action="back"><i data-lucide="arrow-left"></i> Tất cả tài khoản đầu tư</button></div><div class="invest-detail-title"><span class="invest-icon ${item.kind}"><i data-lucide="${investIconName[item.kind]}"></i></span><div><h2>${esc(item.name)}</h2><small>${investKindText(item)}</small></div>${investMenu(item.id,item.name)}</div>${item.kind==='realEstate'?investLandDetail(item):securityLike(item)?investSecurityDetail(item):investPositionDetail(item)}<div class="invest-detail-foot"><button type="button" class="health-link-btn" data-invest-action="open-history" data-id="${item.id}"><i data-lucide="list"></i> Xem toàn bộ giao dịch của tài khoản trong Ghi chép thu chi</button></div>`;
    lucide.createIcons();
  }
  function showInvestDetail(id){state.investDetailId=String(id);history.replaceState(null,'',`#invest-${id}`);renderInvestDetail();$('.pages')?.scrollTo?.({top:0})}
  function showInvestList(){state.investDetailId=null;$('#investDetail').hidden=true;$('#investContent').hidden=false;history.replaceState(null,'','#invest');renderInvestDetail()}
  function renderInvest(){
    const data=state.invest;if(!data)return;
    const {gold,forex,securities,realEstate}=data.holdings,positions=[...gold,...forex],kindLabel={gold:'vàng',securities:'chứng khoán',forex:'ngoại tệ',realEstate:'bất động sản'};
    const value=investTotal(positions,item=>item.value===null?item.cost:item.value)+investTotal([...securities,...realEstate],item=>item.balance);
    $('#investSummary').innerHTML=[
      `<div class="report-metric net"><span>Tổng giá trị đầu tư</span><strong>${money(value)}</strong><small>Vàng và ngoại tệ theo giá hiện tại; chứng khoán và bất động sản theo số dư</small></div>`,
      `<div class="report-metric"><span>Giá vốn vàng và ngoại tệ</span><strong>${money(investTotal(positions,item=>item.cost))}</strong><small>Giá vốn bình quân các vị thế đang giữ</small></div>`,
      `<div class="report-metric"><span>Lãi/lỗ chưa chốt</span><strong>${investPnlText(investTotal(positions.filter(item=>item.unrealized!==null),item=>item.unrealized))}</strong><small>Vàng và ngoại tệ, so với giá hiện tại</small></div>`,
      `<div class="report-metric"><span>Lãi/lỗ đã chốt</span><strong>${investPnlText(investTotal(positions,item=>item.realized))}</strong><small>Vàng và ngoại tệ · chứng khoán và bất động sản đã hạch toán ${signedMoney(Math.round(investTotal([...securities,...realEstate],item=>item.totalProfit)))}</small></div>`
    ].join('');
    $('#investSuggestions').innerHTML=data.suggestions.length?`<div class="invest-suggest"><h3>Tài khoản có vẻ là tài khoản đầu tư</h3>${data.suggestions.map(item=>`<div><span><b>${esc(item.name)}</b> · ${kindLabel[item.kind]} · ${money(item.balance)}${item.candidates?` · đọc được ${item.candidates.count} lần mua (${numberText(item.candidates.quantity)} lượng) từ diễn giải`:''}</span><button type="button" class="health-link-btn" data-invest-action="convert" data-id="${item.id}" data-kind="${item.kind}"><i data-lucide="settings-2"></i> Thiết lập</button></div>`).join('')}</div>`:'';
    $('#investGoldNote').textContent=data.prices.gold?`${data.prices.gold.source} bán ra ${money(data.prices.gold.price)}/lượng (ngày ${formatDay(data.prices.gold.date)}). Mọi loại vàng tạm định giá theo giá SJC; giá thu mua thấp hơn.`:'Chưa lấy được giá vàng từ finwealth.';
    $('#investForexNote').textContent=data.prices.fx?`Tỷ giá ngày ${formatDay(data.prices.fx.date)}: ưu tiên giá Vietcombank mua tiền mặt, mã không có thì dùng tỷ giá trung bình thị trường.`:'Chưa lấy được tỷ giá.';
    const empty=text=>`<div class="api-empty">${text}</div>`;
    $('#investGold').innerHTML=gold.map(investListCard).join('')||empty('Chưa có tài khoản vàng. Bấm “Thêm tài khoản đầu tư” rồi chọn Vàng.');
    $('#investSecurities').innerHTML=securities.map(investListCard).join('')||empty('Chưa có tài khoản chứng khoán.');
    $('#investRealEstate').innerHTML=realEstate.map(investListCard).join('')||empty('Chưa có tài khoản bất động sản.');
    $('#investForex').innerHTML=forex.map(investListCard).join('')||empty('Chưa có tài khoản ngoại tệ. Bấm “Thêm tài khoản đầu tư” rồi chọn Ngoại tệ.');
    lucide.createIcons();renderInvestDetail();
  }
  async function loadInvest(){
    try{const [result,assets]=await Promise.all([api('/investments'),api('/accounts?type=asset')]);state.invest=result.data;state.assets=assets.data;state.loadedAt.invest=Date.now();renderInvest()}
    catch(error){$('#investSummary').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`;toast(`Không tải được dữ liệu đầu tư: ${error.message}`,true)}
  }
  const investGoldTypes=()=>state.invest?.goldTypes||['SJC'];
  const fillOptions=(select,items,selected)=>{select.innerHTML=items.map(item=>`<option value="${esc(item)}">${esc(item)}</option>`).join('');if(selected&&items.includes(selected))select.value=selected};
  // Thêm mới hoặc thiết lập loại đầu tư cho tài khoản đã có
  function syncInvestAccountFields(){
    const modal=state.investModal,kind=$('#investKind').value,setup=modal.mode==='setup';
    $('#investNameRow').hidden=setup;$('#investKind').disabled=setup;
    $('#investGoldTypeRow').hidden=kind!=='gold';$('#investCurrencyRow').hidden=kind!=='forex';
    $('#investOpeningBox').hidden=!setup||['securities','realEstate'].includes(kind);
    $('#investOpeningTypeRow').hidden=kind!=='gold';$('#investOpeningUnitRow').hidden=kind!=='gold';
    $('#investOpeningQtyLabel').textContent=kind==='gold'?'Số lượng đang giữ':`Số ${$('#investCurrency').value.toUpperCase()||'ngoại tệ'} đang giữ`;
    const rate=state.invest?.prices?.fx?.rates?.[$('#investCurrency').value.toUpperCase()];
    $('#investCurrencyHint').textContent=rate?`Tỷ giá hiện tại ${money(rate.rate)}/${$('#investCurrency').value.toUpperCase()} (${rate.source}).`:'Nhập mã 3 chữ cái có trong danh sách gợi ý; tỷ giá lấy tự động mỗi ngày.';
  }
  function openInvestAccountModal(mode,account=null,kind='gold'){
    if(!state.invest)return;
    const meta=account?.invest||null;
    state.investModal={mode,id:account?.id||null,candidates:[]};
    $('#investAccountTitle').textContent=mode==='setup'?`Thiết lập tài khoản đầu tư · ${account.name}`:'Thêm tài khoản đầu tư';
    $('#investKind').value=meta?.kind||kind;$('#investName').value='';
    fillOptions($('#investGoldType'),investGoldTypes(),meta?.goldType);fillOptions($('#investOpeningGoldType'),investGoldTypes(),meta?.opening?.goldType||meta?.goldType);
    $('#investCurrencyList').innerHTML=Object.keys(state.invest.prices.fx?.rates||{}).sort().map(code=>`<option value="${code}"></option>`).join('');
    $('#investCurrency').value=meta?.currency||(mode==='setup'&&account&&/usd|ngoại tệ|ngoai te/i.test(account.name)?'USD':'');
    // Số dư đầu gồm nhiều loại vàng: form chỉ sửa được một khoản nên giữ nguyên danh sách, không gửi lại khi lưu.
    const openings=[].concat(meta?.opening||[]),multi=openings.length>1,opening=multi?null:openings[0];
    state.investModal.keepOpening=multi;
    ['#investOpeningGoldType','#investOpeningUnit','#investOpeningQty','#investOpeningCost','#investOpeningDate'].forEach(selector=>{$(selector).disabled=multi});
    $('#investOpeningUnit').value='luong';$('#investOpeningQty').value=opening?String(opening.quantity):'';
    $('#investOpeningCost').value=opening?String(opening.cost):(account?String(Math.max(0,Math.round(Number(account.balance)||0))):'');
    $('#investOpeningDate').value=opening?.date||isoDate();
    $('#investOpeningHint').textContent=multi?`Số dư đầu gồm ${openings.length} khoản (${openings.map(entry=>`${numberText(entry.quantity)} ${entry.goldType||''}`.trim()).join(', ')}), được giữ nguyên khi lưu.`:`Vị thế đang có từ trước: nhập số lượng và tổng giá vốn để tính lãi/lỗ.${account?` Số dư Firefly hiện tại: ${money(account.balance)}.`:''} Bỏ trống số lượng nếu chỉ muốn đánh dấu loại tài khoản.`;
    syncInvestAccountFields();$('#investAccountModal').classList.add('open');lucide.createIcons();loadImportCandidates();
  }
  // Lần mua cũ ghi số lượng trong diễn giải (vd. "Mua 2 cây vàng", "(200 usd)") để đưa vào sổ vị thế.
  async function loadImportCandidates(){
    const modal=state.investModal,box=$('#investImportBox'),kind=$('#investKind').value,currency=$('#investCurrency').value.trim().toUpperCase();
    if(!modal||modal.mode!=='setup'||['securities','realEstate'].includes(kind)||(kind==='forex'&&!/^[A-Z]{3}$/.test(currency))){box.hidden=true;return}
    try{
      const result=await api(`/investments/${modal.id}/import-candidates?kind=${kind}&currency=${currency}`);
      if(state.investModal!==modal)return;
      modal.candidates=result.data;box.hidden=!modal.candidates.length;
      $('#investImportList').innerHTML=modal.candidates.map((entry,index)=>`<label class="invest-import-row"><input type="checkbox" data-import-index="${index}" checked><span><b>${formatDay(entry.date)}</b> · ${esc(entry.description)}</span><em>${kind==='gold'?`${numberText(entry.quantity)} lượng`:`${numberText(entry.quantity,2)} ${esc(currency)}`} · ${money(entry.amount)} (${money(entry.price)}/${kind==='gold'?'lượng':esc(currency)})</em></label>`).join('');
    }catch(error){box.hidden=true}
  }
  const closeInvestAccountModal=()=>{state.investModal=null;$('#investAccountModal').classList.remove('open')};
  async function saveInvestAccount(){
    const modal=state.investModal;if(!modal)return;
    const kind=$('#investKind').value,button=$('#saveInvestAccount'),body={kind,goldType:$('#investGoldType').value,currency:$('#investCurrency').value.trim().toUpperCase()};
    if(modal.mode==='create'){body.name=$('#investName').value.trim();if(!body.name)return toast('Vui lòng nhập tên tài khoản.',true)}
    if(kind==='forex'&&!/^[A-Z]{3}$/.test(body.currency))return toast('Vui lòng nhập mã ngoại tệ gồm 3 chữ cái, ví dụ USD.',true);
    if(modal.mode==='setup'&&!modal.keepOpening&&!['securities','realEstate'].includes(kind)&&$('#investOpeningQty').value!==''){
      const unit=kind==='gold'&&$('#investOpeningUnit').value==='chi'?0.1:1,quantity=Number($('#investOpeningQty').value)*unit,cost=Number($('#investOpeningCost').value||0);
      if(!(quantity>0)||!Number.isFinite(cost)||cost<0||!$('#investOpeningDate').value)return toast('Vị thế ban đầu cần số lượng lớn hơn 0, giá vốn không âm và ngày bắt đầu.',true);
      body.opening={date:$('#investOpeningDate').value,quantity,cost,goldType:$('#investOpeningGoldType').value};
    }
    const picked=modal.mode==='setup'?$$('#investImportList [data-import-index]:checked').map(box=>modal.candidates[Number(box.dataset.importIndex)]).filter(Boolean):[];
    button.disabled=true;
    try{await api(modal.mode==='setup'?`/investments/${modal.id}/setup`:'/investments',{method:'POST',body:JSON.stringify(body)});if(picked.length)await api(`/investments/${modal.id}/import-trades`,{method:'POST',body:JSON.stringify({items:picked.map(entry=>({id:entry.id,quantity:entry.quantity,goldType:$('#investOpeningGoldType').value}))})});closeInvestAccountModal();toast(modal.mode==='setup'?`Đã thiết lập tài khoản đầu tư${picked.length?`, nhập ${picked.length} lần mua từ diễn giải`:''}.`:'Đã tạo tài khoản đầu tư.');invalidateLoaded();await load(true);await reloadActivePanels()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  // Mua/bán vàng hoặc ngoại tệ
  function tradeValues(){
    const context=state.tradeContext,gold=context.kind==='gold',chi=gold&&$('#tradeUnit').value==='chi';
    return {gold,chi,goldType:$('#tradeGoldType').value,qty:(Number($('#tradeQty').value)||0)*(chi?0.1:1),price:(Number($('#tradePrice').value)||0)*(chi?10:1)};
  }
  function currentTradePrice(){
    const context=state.tradeContext,position=investPosition(context.id),chi=context.kind==='gold'&&$('#tradeUnit').value==='chi';
    return position?.price?(chi?position.price/10:position.price):0;
  }
  function updateTradePreview(){
    const context=state.tradeContext;if(!context)return;
    const position=investPosition(context.id),{gold,qty,price,goldType}=tradeValues(),amount=Math.round(qty*price),key=gold?goldType:position.defaultKey,lot=position.lots.find(item=>item.key===key),held=lot?.quantity||0;
    $('#tradeQtyHint').innerHTML=context.side==='sell'?`Đang giữ ${investQuantityText(context.kind,held,position.defaultKey)}${held>1e-6?` <button type="button" class="link-btn" data-trade-all>Bán hết</button>`:''}`:'';
    const current=currentTradePrice();
    $('#tradePriceHint').innerHTML=current?`Giá hiện tại ${money(current)}${gold?($('#tradeUnit').value==='chi'?'/chỉ':'/lượng'):`/${position.defaultKey}`} <button type="button" class="link-btn" data-trade-current>Dùng giá này</button>`:'Chưa có giá hiện tại, hãy nhập giá.';
    let html=`<div><span>${context.side==='gift'?'Giá vốn ghi nhận (giá trị lúc nhận)':'Thành tiền'}</span><strong>${money(amount)}</strong></div>`;
    if(context.side==='sell'){
      const costOut=held>1e-6?Math.round(lot.cost*Math.min(qty,held)/held):0,profit=amount-costOut;
      html+=`<div><span>Giá vốn phần bán</span><strong>${money(costOut)}</strong></div><div><span>Lãi/lỗ chốt</span><strong>${investPnlText(amount?profit:null)}</strong></div>`;
    }
    $('#tradePreview').innerHTML=html;
  }
  function fillCounterpartSelect(select,excludeId,selected=''){
    const accounts=state.assets.filter(item=>item.active&&String(item.id)!==String(excludeId)&&item.typeLabel!=='savingAsset'&&item.group!=='provision').sort((a,b)=>(a.group==='cash'?0:1)-(b.group==='cash'?0:1)||a.name.localeCompare(b.name,'vi'));
    select.innerHTML='<option value="">Chọn tài khoản</option>'+accounts.map(item=>`<option value="${item.id}">${esc(item.name)} (${money(item.balance)})</option>`).join('');
    if(selected&&accounts.some(item=>String(item.id)===String(selected)))select.value=String(selected);
  }
  function openTradeModal(id,side){
    const position=investPosition(id);if(!position)return;
    const gold=position.kind==='gold',best=[...position.lots].sort((a,b)=>b.quantity-a.quantity)[0];
    state.tradeContext={id:String(id),side,kind:position.kind};
    const gift=side==='gift';
    $('#investTradeTitle').textContent=`${gift?'Nhận tặng':side==='buy'?'Mua thêm':'Bán bớt'} ${gold?'vàng':position.defaultKey}`;
    $('#tradeCounterpart').closest('.form-row').hidden=gift;$('#tradeNoteRow').hidden=!gift;$('#tradeNote').value='';
    $('#investTradeSummary').innerHTML=`<div><p class="sav-name">${esc(position.name)}</p><p class="sav-bank">${position.quantity>1e-6?`Đang giữ ${investQuantityText(position.kind,position.quantity,position.defaultKey)}`:'Chưa giữ'}</p></div>`;
    $('#tradeGoldTypeRow').hidden=!gold;$('#tradeUnitRow').hidden=!gold;
    fillOptions($('#tradeGoldType'),investGoldTypes(),side==='sell'&&best?best.key:position.defaultKey);$('#tradeUnit').value='luong';
    $('#tradeQty').value='';$('#tradeDate').value=isoDate();
    $('#tradeQtyLabel').textContent=gold?`Số lượng (${$('#tradeUnit').value==='chi'?'chỉ':'lượng'})`:`Số ${position.defaultKey}`;
    $('#tradePriceLabel').textContent=gift?`Giá trị tính lúc nhận (đ/${gold?'lượng':position.defaultKey})`:`${gold?'Giá':'Tỷ giá'} ${side==='buy'?'mua':'bán'} (đ/${gold?'lượng':position.defaultKey})`;
    $('#tradeCounterpartLabel').textContent=side==='buy'?'Trả từ tài khoản':'Nhận tiền vào tài khoản';
    fillCounterpartSelect($('#tradeCounterpart'),id);
    const price=currentTradePrice();$('#tradePrice').value=price?String(Math.round(price*100)/100):'';
    updateTradePreview();$('#investTradeModal').classList.add('open');$('#tradeQty').focus();lucide.createIcons();
  }
  const closeTradeModal=()=>{state.tradeContext=null;$('#investTradeModal').classList.remove('open')};
  async function confirmTrade(){
    const context=state.tradeContext;if(!context)return;
    const position=investPosition(context.id),values=tradeValues(),counterpartId=$('#tradeCounterpart').value,button=$('#confirmInvestTrade');
    if(!(values.qty>0))return toast('Vui lòng nhập số lượng lớn hơn 0.',true);
    if(!(values.price>0))return toast('Vui lòng nhập giá lớn hơn 0.',true);
    if(!$('#tradeDate').value)return toast('Vui lòng chọn ngày.',true);
    if(context.side!=='gift'&&!counterpartId)return toast(context.side==='buy'?'Vui lòng chọn tài khoản trả tiền.':'Vui lòng chọn tài khoản nhận tiền.',true);
    button.disabled=true;
    try{
      const result=await api(`/investments/${context.id}/trade`,{method:'POST',body:JSON.stringify({side:context.side,quantity:Math.round(values.qty*1e6)/1e6,price:Math.round(values.price*100)/100,date:$('#tradeDate').value,counterpartId,note:context.side==='gift'?$('#tradeNote').value.trim():undefined,goldType:values.gold?values.goldType:undefined})});
      closeTradeModal();toast(context.side==='gift'?`Đã ghi nhận quà tặng, giá vốn ${money(result.data.amount)}.`:context.side==='buy'?`Đã mua, trừ ${money(result.data.amount)} từ tài khoản.`:`Đã bán, nhận ${money(result.data.amount)}${result.data.profit?` (${result.data.profit>0?'lãi':'lỗ'} ${money(Math.abs(result.data.profit))})`:''}.`);
      invalidateLoaded();await load(true);await reloadActivePanels();
    }catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  // Nạp/rút tiền chứng khoán và hạch toán lãi/lỗ
  function openCashModal(id,direction){
    const item=investSecurity(id);if(!item)return;
    state.cashContext={id:String(id),direction};
    const land=item.kind==='realEstate';$('#investCashTitle').textContent=`${direction==='in'?(land?'Đầu tư thêm vào':'Nạp tiền vào'):(land?'Thu tiền về từ':'Rút tiền từ')} ${item.name}`;
    $('#investCashSummary').innerHTML=`<div><p class="sav-name">${esc(item.name)}</p><p class="sav-bank">${land?'Giá vốn sổ sách':'Giá trị tài khoản'} ${money(item.balance)}</p></div>`;
    $('#cashAmount').value='';$('#cashNote').value='';$('#cashDate').value=isoDate();
    $('#cashCounterpartLabel').textContent=direction==='in'?'Lấy tiền từ tài khoản':'Chuyển tiền về tài khoản';
    fillCounterpartSelect($('#cashCounterpart'),id);
    $('#investCashModal').classList.add('open');$('#cashAmount').focus();
  }
  const closeCashModal=()=>{state.cashContext=null;$('#investCashModal').classList.remove('open')};
  async function confirmCash(){
    const context=state.cashContext;if(!context)return;
    const amount=Math.round(Number($('#cashAmount').value)),counterpartId=$('#cashCounterpart').value,button=$('#confirmInvestCash');
    if(!Number.isFinite(amount)||amount<=0)return toast('Vui lòng nhập số tiền lớn hơn 0.',true);
    if(!$('#cashDate').value)return toast('Vui lòng chọn ngày.',true);
    if(!counterpartId)return toast('Vui lòng chọn tài khoản đối ứng.',true);
    button.disabled=true;
    try{await api(`/investments/${context.id}/cash`,{method:'POST',body:JSON.stringify({direction:context.direction,amount,date:$('#cashDate').value,counterpartId,note:$('#cashNote').value})});closeCashModal();toast(context.direction==='in'?'Đã nạp tiền vào tài khoản chứng khoán.':'Đã rút tiền về tài khoản.');invalidateLoaded();await load(true);await reloadActivePanels()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  const pnlAccount=()=>state.assets.find(item=>String(item.id)===String(state.pnlAccountId));
  function openPnlModal(accountId){
    const account=state.assets.find(item=>String(item.id)===String(accountId));if(!account)return toast('Không tìm thấy tài khoản.',true);
    state.pnlAccountId=account.id;
    $('#pnlSummary').innerHTML=`<div><p class="sav-name">${esc(account.name)}</p><p class="sav-bank">Giá trị hiện tại trong Firefly</p></div><dl><div><dt>Số dư</dt><dd>${money(account.balance)}</dd></div></dl>`;
    $('#pnlAmount').value='';$('#pnlNote').value='';$('#pnlDate').value=isoDate();
    $('#pnlModal').classList.add('open');$('#pnlAmount').focus();
  }
  const closePnlModal=()=>{state.pnlAccountId=null;$('#pnlModal').classList.remove('open')};
  async function confirmPnl(){
    const account=pnlAccount(),button=$('#confirmPnl'),amount=Math.round(Number($('#pnlAmount').value));
    if(!account)return;
    if(!Number.isFinite(amount)||amount===0||$('#pnlAmount').value==='')return toast('Vui lòng nhập số lãi (dương) hoặc lỗ (âm) khác 0.',true);
    if(!$('#pnlDate').value)return toast('Vui lòng chọn ngày hạch toán.',true);
    button.disabled=true;
    try{await api(`/accounts/${account.id}/investment-pnl`,{method:'POST',body:JSON.stringify({amount,date:$('#pnlDate').value,note:$('#pnlNote').value})});closePnlModal();toast(amount>0?'Đã hạch toán lãi.':'Đã hạch toán lỗ.');invalidateLoaded();await load(true);await reloadActivePanels()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  $('#openAddInvest').addEventListener('click',()=>openInvestAccountModal('create'));
  $('#refreshInvest').addEventListener('click',async()=>{const button=$('#refreshInvest');button.disabled=true;try{await api('/refresh',{method:'POST'});invalidateLoaded();await loadInvest()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  async function investRequest(path,options,message,confirmText){
    if(!confirm(confirmText))return;
    try{await api(path,options);toast(message);invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}
  }
  const handleInvestClick=event=>{
    const trigger=event.target.closest('[data-invest-menu]');
    if(trigger){event.stopPropagation();const menu=trigger.closest('.account-action-menu');$$('.account-action-menu.open').forEach(item=>{if(item!==menu)item.classList.remove('open')});menu.classList.toggle('open');return}
    const button=event.target.closest('[data-invest-action]');if(!button||button.disabled)return;
    const {investAction:action,id}=button.dataset,account=state.assets.find(item=>String(item.id)===String(id));
    if(action==='open-detail')return showInvestDetail(id);
    if(action==='back')return showInvestList();
    if(action==='open-history')return openAccountHistory(id);
    if(action==='open-txn')return openTransactionInHistory(button.dataset.txn,id);
    if(action==='property-income'||action==='property-expense'){state.prefillAccountId=null;resetTransactionEdit();selectType(action==='property-income'?'income':'expense');state.pendingProperty=String(id);$('#addTxnModal').classList.add('open');ensureCategories();ensureProperties().then(renderPropertyOptions);return}
    if(action==='edit-account')return account?openEditAccount(account):toast('Không tìm thấy tài khoản.',true);
    if(action==='unset')return investRequest(`/investments/${id}/unset`,{method:'POST',body:'{}'},'Đã gỡ khỏi nhóm đầu tư. Tài khoản và giao dịch vẫn còn.',`Gỡ “${button.dataset.name}” khỏi nhóm đầu tư? Tài khoản và mọi giao dịch được giữ nguyên, chỉ không còn tính giá vốn, lãi/lỗ.`);
    if(action==='delete-account')return investRequest(`/accounts/${id}`,{method:'DELETE'},'Đã xóa tài khoản.',`Xóa vĩnh viễn tài khoản “${button.dataset.name}” cùng các giao dịch của nó? Không thể hoàn tác.`);
    if(action==='delete-trade')return investRequest(`/investments/${id}/trades/${button.dataset.trade}`,{method:'DELETE'},'Đã xóa giao dịch.','Xóa lần mua/bán này? Khoản chuyển tiền và khoản lãi/lỗ đi kèm cũng bị xóa khỏi Firefly, không thể hoàn tác.');
    if(action==='delete-entry')return investRequest(`/transactions/${button.dataset.entry}`,{method:'DELETE'},'Đã xóa giao dịch.','Xóa giao dịch này khỏi Firefly? Giá trị tài khoản sẽ thay đổi tương ứng, không thể hoàn tác.');
    if(action==='buy'||action==='sell'||action==='gift')openTradeModal(id,action);
    else if(action==='cash-in'||action==='cash-out')openCashModal(id,action==='cash-in'?'in':'out');
    else if(action==='pnl')openPnlModal(id);
    else if((action==='setup'||action==='convert')&&account)openInvestAccountModal('setup',account,button.dataset.kind||account.invest?.kind||'gold');
  };
  $('#investContent').addEventListener('click',handleInvestClick);$('#investDetail').addEventListener('click',handleInvestClick);
  $('#investContent').addEventListener('keydown',event=>{const card=event.target.closest('[data-invest-action="open-detail"]');if(card&&(event.key==='Enter'||event.key===' ')){event.preventDefault();showInvestDetail(card.dataset.id)}});
  ['#investKind','#investCurrency'].forEach(id=>$(id).addEventListener('input',()=>state.investModal&&syncInvestAccountFields()));
  $('#investCurrency').addEventListener('change',loadImportCandidates);
  $('#closeInvestAccount').addEventListener('click',closeInvestAccountModal);$('#cancelInvestAccount').addEventListener('click',closeInvestAccountModal);$('#saveInvestAccount').addEventListener('click',saveInvestAccount);
  ['#tradeQty','#tradePrice','#tradeGoldType'].forEach(id=>$(id).addEventListener('input',updateTradePreview));
  $('#tradeUnit').addEventListener('change',()=>{const context=state.tradeContext;if(!context)return;const chi=$('#tradeUnit').value==='chi',price=currentTradePrice();$('#tradeQtyLabel').textContent=`Số lượng (${chi?'chỉ':'lượng'})`;$('#tradePriceLabel').textContent=context.side==='gift'?`Giá trị tính lúc nhận (đ/${chi?'chỉ':'lượng'})`:`Giá ${context.side==='buy'?'mua':'bán'} (đ/${chi?'chỉ':'lượng'})`;$('#tradePrice').value=price?String(Math.round(price*100)/100):'';updateTradePreview()});
  $('#investTradeModal').addEventListener('click',event=>{
    const context=state.tradeContext;if(!context)return;
    if(event.target.closest('[data-trade-current]')){const price=currentTradePrice();if(price){$('#tradePrice').value=String(Math.round(price*100)/100);updateTradePreview()}}
    if(event.target.closest('[data-trade-all]')){const position=investPosition(context.id),key=context.kind==='gold'?$('#tradeGoldType').value:position.defaultKey,held=position.lots.find(item=>item.key===key)?.quantity||0,chi=context.kind==='gold'&&$('#tradeUnit').value==='chi';$('#tradeQty').value=String(Math.round(held*(chi?10:1)*1e6)/1e6);updateTradePreview()}
  });
  $('#closeInvestTrade').addEventListener('click',closeTradeModal);$('#cancelInvestTrade').addEventListener('click',closeTradeModal);$('#confirmInvestTrade').addEventListener('click',confirmTrade);
  $('#closeInvestCash').addEventListener('click',closeCashModal);$('#cancelInvestCash').addEventListener('click',closeCashModal);$('#confirmInvestCash').addEventListener('click',confirmCash);
  $('#closePnlModal').addEventListener('click',closePnlModal);$('#cancelPnl').addEventListener('click',closePnlModal);$('#confirmPnl').addEventListener('click',confirmPnl);
  // ===== Bảo hiểm: hợp đồng, kỳ phí, giá trị tài khoản và thời gian còn bảo vệ. Dữ liệu nằm trong wallet-ui.db; giao dịch Firefly chỉ được gán vào hợp đồng, không bị sửa. =====
  const insKindText={life:'Nhân thọ',health:'Sức khỏe',other:'Khác'},insIconName={life:'shield-check',health:'heart',other:'umbrella'};
  const insPhaseText={mandatory:'Đang trong giai đoạn đóng phí bắt buộc',flexible:'Đóng phí linh hoạt',regular:'Đóng phí định kỳ',renewal:'Tái tục hằng năm',none:'Không có kỳ phí cố định',inactive:'Không còn hiệu lực'};
  const insPeriodText={year:'năm',half:'nửa năm',quarter:'quý',month:'tháng'},insStatusText={active:'Đang hiệu lực',lapsed:'Mất hiệu lực',ended:'Đã kết thúc'};
  const insLinkKindText={premium:'Phí định kỳ',topup:'Đóng thêm',withdraw:'Rút về',fee:'Ghi chi phí từ tài khoản bảo hiểm',mirror:'Bản sao (không tính)'},insLevelText={danger:'Gấp',warn:'Chú ý',info:'Lưu ý',ok:'Khớp'};
  const insBenefitCategoryText={death:'Tử vong / TTTBVV',accident:'Tai nạn',critical:'Bệnh hiểm nghèo / ung thư',medical:'Y tế',investment:'Đầu tư, lãi suất',bonus:'Thưởng, cộng thêm',support:'Hỗ trợ khác',other:'Khác'};
  const insChip=(level,text)=>`<span class="ins-chip ${level}">${esc(text)}</span>`;
  const insYears=value=>`${numberText(Math.round(value*10)/10,1)} năm`;
  const insContract=id=>state.insurance?.contracts.find(item=>String(item.id)===String(id));
  const insProfileName=id=>state.insurance?.profiles.find(item=>item.id===id)?.name||'—';
  const insAddDays=(value,count)=>{const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+count);return date.toISOString().slice(0,10)};
  const isInsuranceTab=()=>$('#page-wallet').classList.contains('active')&&$('#wc-insurance').classList.contains('active');
  const insMetric=(label,html,note,key)=>`<div class="report-metric"><span>${label}${key?` ${tip(key)}`:''}</span><strong>${html}</strong><small>${note}</small></div>`;
  const insPremiumText=item=>insPeriodText[item.premiumPeriod]&&item.premiumAmount>0?`${money(item.premiumAmount)}/${insPeriodText[item.premiumPeriod]}`:item.premiumPeriod==='single'&&item.premiumAmount>0?`${money(item.premiumAmount)} một lần`:'—';
  function insChips(item){
    const cfg=state.insurance.settings,chips=[];
    if(item.status!=='active')return insChip('muted',insStatusText[item.status]);
    if(item.due?.state==='grace')chips.push(insChip('danger',`Quá hạn · còn ${item.due.lapseIn} ngày ân hạn`));
    else if(item.due)chips.push(insChip(item.due.state==='soon'?(item.due.daysLeft<=cfg.reminderDays[1]?'danger':'warn'):'ok',`${item.phase==='renewal'?'Tái tục':'Đến hạn'} ${formatDay(item.due.date)} · còn ${item.due.daysLeft} ngày`));
    else if(item.phase==='flexible')chips.push(insChip('info','Đóng phí linh hoạt'));
    if(item.cover){
      if(item.cover.years===null)chips.push(insChip('ok','Còn bảo vệ đến hết hợp đồng (ước tính)'));
      else chips.push(insChip(item.cover.years<cfg.coverDangerYears?'danger':item.cover.years<cfg.coverWarnYears?'warn':'ok',`Còn bảo vệ ~${insYears(item.cover.years)}`));
    }else if(item.kind==='life'&&item.asset&&!item.latestValue)chips.push(insChip('muted','Chưa có sao kê giá trị'));
    return chips.join('');
  }
  function insCard(item){
    const stats=[['Số tiền bảo hiểm',item.sumAssured?money(item.sumAssured):'—'],['Phí mỗi kỳ',insPremiumText(item)],['Đã đóng',money(item.paid)],...(item.kind==='life'?[['Số dư hiện tại',item.latestValue?money(item.latestValue.value):'chưa có sao kê'],['Chi phí đã bị trừ',item.fees!==null?`${money(item.fees)}${item.feeShare!==null?` (${Math.round(item.feeShare*100)}%)`:''}`:'—']]:[['Năm hợp đồng',item.policyYear?`Năm ${item.policyYear}`:'—']])];
    return `<div class="invest-card compact" role="button" tabindex="0" data-ins-action="open" data-id="${item.id}"><div class="invest-card-head"><span class="invest-icon ins-${item.kind}"><i data-lucide="${insIconName[item.kind]}"></i></span><div class="invest-card-title"><b>${esc(item.name)}</b><small>${esc([item.insurer,item.policyNo].filter(Boolean).join(' · ')||insKindText[item.kind])}</small>${item.coInsured?.length?`<small>Bảo vệ thêm: ${esc(item.coInsured.join(', '))}</small>`:''}</div><i class="invest-chevron" data-lucide="chevron-right"></i></div><div class="ins-chips">${insChips(item)}</div><div class="invest-mini-stats">${stats.map(([name,html])=>`<div><span>${name}</span><b>${html}</b></div>`).join('')}</div></div>`;
  }
  function renderInsurance(){
    const data=state.insurance;if(!data)return;
    const summary=data.summary,paidWithStatement=data.report?.totals.paidWithStatement||0;
    $('#insuranceSummary').innerHTML=[
      insMetric('Phí 12 tháng tới',money(summary.planned12),'Kỳ phí bắt buộc hoặc tái tục chưa đóng','ins.planned'),
      insMetric('Tổng tiền đã đóng',money(summary.paid),`12 tháng qua: ${money(summary.last12)}`,'ins.last12'),
      insMetric('Số dư các hợp đồng',summary.withStatement?money(summary.value):'—',`${summary.withStatement}/${summary.activeCount} hợp đồng có sao kê · chỉ để theo dõi, không tính vào tài sản`,'ins.value'),
      insMetric('Chi phí công ty đã trừ',summary.withStatement?money(summary.fees):'—',summary.withStatement&&paidWithStatement?`${Math.round(summary.fees/paidWithStatement*100)}% số tiền đã đóng · xem Báo cáo › Chi phí bảo hiểm`:'Cần sao kê giá trị','ins.fees')
    ].join('');
    $('#insuranceAttention').innerHTML=summary.attention.length?`<div class="invest-suggest ins-attention"><h3>Cần chú ý</h3>${summary.attention.map(item=>`<div>${insChip(item.level,insLevelText[item.level])}<span><b>${esc(insContract(item.contractId)?.name||'')}</b> · ${esc(item.text)}</span><button type="button" class="health-link-btn" data-ins-action="open" data-id="${item.contractId}"><i data-lucide="arrow-right"></i> Mở</button></div>`).join('')}</div>`:'';
    $('#insuranceCoverage').innerHTML=insScopeNote(data)+insCoverageHtml(data);
    $('#insuranceGroups').innerHTML=data.contracts.length?data.people.map(person=>{
      const list=data.contracts.filter(item=>item.insured===person),planned=list.reduce((total,item)=>total+item.planned12,0);
      return `<section class="health-section"><div class="health-section-head"><h2>${esc(person)}</h2><p>${list.length} hợp đồng · phí 12 tháng tới ${money(planned)}</p></div><div class="invest-list">${list.map(insCard).join('')}</div></section>`;
    }).join(''):'<div class="api-empty">Chưa có hợp đồng bảo hiểm. Bấm “Thêm hợp đồng” để bắt đầu.</div>';
    const rows=data.reconciliation.map(entry=>`<div><span>${esc(insProfileName(entry.profileId))} · tài khoản “${esc(entry.name||`#${entry.accountId}`)}”: số dư ${entry.balance===null?'không đọc được':money(entry.balance)}, tổng giá vốn các hợp đồng ${money(entry.booked)}</span>${entry.diff===null?insChip('muted','Không đối chiếu được'):entry.diff===0?insChip('ok','Khớp'):insChip('warn',`Chênh ${signedMoney(entry.diff)}`)}</div>`);
    $('#insuranceReconcile').innerHTML=rows.length||data.warnings.length?`<section class="health-section"><div class="health-section-head"><h2>Đối chiếu với tài khoản Firefly ${tip('ins.reconcile')}</h2></div><div class="ins-reconcile">${rows.join('')}${data.warnings.map(text=>`<p class="health-note">${esc(text)}</p>`).join('')}</div></section>`:'';
    lucide.createIcons();renderInsuranceDetail();
  }
  // Mỗi hợp đồng do một hồ sơ quản lý: tab và báo cáo chỉ hiện hợp đồng của hồ sơ đang xem.
  const insScopeNote=data=>data.group?`<p class="health-note ins-scope">Đang xem tất cả hợp đồng của <b>${esc(data.group.name)}</b> (${data.group.members.map(esc).join(', ')}). Chọn một hồ sơ cụ thể để thêm hoặc sửa hợp đồng.</p>`:`<p class="health-note ins-scope">Hợp đồng đang quản lý ở hồ sơ <b>${esc(data.profiles.find(item=>item.id===data.currentProfileId)?.name||'')}</b>.${data.otherProfiles?.length?` ${data.otherProfiles.map(item=>`Hồ sơ ${esc(item.name)} còn ${item.count} hợp đồng`).join('; ')} (đổi hồ sơ ở góc trên để xem).`:''}</p>`;
  // Mức bảo vệ theo người, cộng từ các quyền lợi chính của mọi hợp đồng đang hiệu lực.
  function insCoverageHtml(data){
    if(!data.coverage?.length)return '';
    const cats=['death','accident','critical'];
    const rows=data.coverage.map(person=>`<tr><td><b>${esc(person.insured)}</b><small>${person.contracts.map(esc).join(' · ')}</small></td>${cats.map(cat=>`<td class="num-col">${person.totals[cat]?money(person.totals[cat]):'<span class="muted">—</span>'}</td>`).join('')}<td>${person.waiting?insChip('warn',`${person.waiting} quyền lợi đang chờ`):''}</td></tr>`).join('');
    return `<section class="health-section"><div class="health-section-head"><h2>Mức bảo vệ theo người ${tip('ins.coverage')}</h2><p>Cộng các quyền lợi chính (★) của hợp đồng đang hiệu lực. “—” là người này chưa có quyền lợi chính nhóm đó trong hợp đồng nào.</p></div><div class="health-table-wrap ins-coverage"><table class="invest-table"><thead><tr><th>Người được bảo hiểm</th>${cats.map(cat=>`<th class="num-col">${insBenefitCategoryText[cat]}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }
  const insBenefitChip=benefit=>benefit.status==='waiting'?insChip('warn',`Chờ đến ${formatDay(benefit.waitEnd)}`):benefit.status==='expired'?insChip('muted','Hết hiệu lực'):benefit.status==='exhausted'?insChip('muted','Hết lượt'):benefit.status==='inactive'?insChip('muted','Hợp đồng không hiệu lực'):insChip('ok','Đang bảo vệ');
  function insBenefitAmount(benefit){
    if(benefit.amount===null||benefit.amount===undefined)return `<span class="muted">theo điều khoản</span>${benefit.basis?`<small>${esc(benefit.basis)}</small>`:''}`;
    const child=benefit.child&&benefit.child.factor<1?`<small>gốc ${money(benefit.amount)} × ${Math.round(benefit.child.factor*100)}% (dưới 4 tuổi bảo hiểm)${benefit.child.nextDate?` · lên ${Math.round(benefit.child.nextFactor*100)}% từ ${formatDay(benefit.child.nextDate)}`:''}</small>`:'';
    return `<b>${money(benefit.amountNow)}</b>${child}${benefit.basis?`<small>${esc(benefit.basis)}</small>`:''}`;
  }
  // Bảng quyền lợi của một hợp đồng, nhóm theo sản phẩm.
  function insBenefitsSection(item){
    const list=item.benefits,products=[...new Set(list.map(benefit=>benefit.product||'Quyền lợi chung'))];
    const row=benefit=>`<tr><td><b>${esc(benefit.name)}</b>${benefit.headline?' <span class="ins-star" title="Quyền lợi chính">★</span>':''}<small>${insBenefitCategoryText[benefit.category]||'Khác'}</small></td><td>${esc(benefit.insured)}</td><td class="ins-amount">${insBenefitAmount(benefit)}</td><td class="ins-cond">${benefit.conditions?esc(benefit.conditions):'<span class="muted">—</span>'}${benefit.waitingDays?`<small>Thời gian chờ ${benefit.waitingDays} ngày${benefit.waitEnd?` (đến ${formatDay(benefit.waitEnd)})`:''}</small>`:''}${benefit.notes?`<small>${esc(benefit.notes)}</small>`:''}</td><td>${insBenefitChip(benefit)}${benefit.endDate?`<small>đến ${formatDay(benefit.endDate)}</small>`:''}</td><td class="num-col">${benefit.maxCount!==null&&benefit.maxCount!==undefined?`<b>${benefit.usedCount}/${benefit.maxCount}</b> <button type="button" class="invest-row-del ins-use" data-ins-action="benefit-use" data-id="${benefit.id}" title="Ghi nhận đã dùng thêm 1 lần"><i data-lucide="plus-circle"></i></button>`:'<span class="muted">—</span>'}</td><td class="num-col ins-row-actions"><button type="button" class="invest-row-del" data-ins-action="benefit-edit" data-id="${benefit.id}" data-contract="${item.id}" title="Sửa quyền lợi"><i data-lucide="pencil"></i></button><button type="button" class="invest-row-del" data-ins-action="benefit-del" data-id="${benefit.id}" title="Xóa quyền lợi"><i data-lucide="trash-2"></i></button></td></tr>`;
    const body=products.map(product=>`<tr class="ins-benefit-group"><td colspan="7">${esc(product)}</td></tr>${list.filter(benefit=>(benefit.product||'Quyền lợi chung')===product).map(row).join('')}`).join('');
    const table=list.length?`<div class="health-table-wrap"><table class="invest-table ins-benefits"><thead><tr><th>Quyền lợi</th><th>Người được BH</th><th>Mức chi trả</th><th>Điều kiện và giới hạn</th><th>Hiệu lực</th><th class="num-col">Đã dùng</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`:'<div class="api-empty">Chưa có quyền lợi nào. Bấm “Thêm quyền lợi” và nhập theo bảng quyền lợi trong hợp đồng.</div>';
    return `<section class="invest-detail-section ins-benefits-section"><h3>Bảng quyền lợi ${tip('ins.benefits')} <small>${list.length} quyền lợi</small> <button type="button" class="health-link-btn ins-add-benefit" data-ins-action="benefit-add" data-contract="${item.id}"><i data-lucide="plus"></i> Thêm quyền lợi</button></h3>${table}</section>`;
  }
  // ===== Báo cáo › Chi phí bảo hiểm: tiền đã đóng, chi phí công ty đã trừ, số dư; dữ liệu từ /api/insurance (report). =====
  async function loadInsuranceData(){state.insurance=(await api('/insurance')).data}
  async function openInsuranceContract(id){openInsuranceTab();await loadInsurance();showInsuranceDetail(id)}
  function renderInsuranceReport(){
    const box=$('#insuranceReport'),data=state.insurance;if(!box||!data)return;
    const report=data.report,totals=report.totals,rows=report.contracts;
    if(!rows.length){box.innerHTML='<div class="api-empty">Chưa có hợp đồng bảo hiểm. Thêm ở Tài khoản › Bảo hiểm.</div>';return}
    const withStatement=rows.filter(row=>row.value!==null),share=totals.paidWithStatement?Math.round(totals.fees/totals.paidWithStatement*100):null;
    const feePerYear=rows.filter(row=>row.status==='active'&&row.feePerYear).reduce((total,row)=>total+row.feePerYear,0),ratio=value=>value===null||value===undefined?'—':`${Math.round(value*100)}%`;
    const tiles=[
      insMetric('Tổng tiền đã đóng',money(totals.paid),`12 tháng qua ${money(data.summary.last12)} · 12 tháng tới (dự kiến) ${money(data.summary.planned12)}`,'ins.paid'),
      insMetric('Số dư các hợp đồng',withStatement.length?money(totals.value):'—',`${withStatement.length}/${rows.length} hợp đồng có sao kê · không tính vào tài sản`,'ins.value'),
      insMetric('Chi phí công ty đã trừ',withStatement.length?money(totals.fees):'—',share!==null?`${share}% số tiền đã đóng (trước ngày sao kê)`:'Cần sao kê giá trị','ins.fees'),
      insMetric('Chi phí bình quân mỗi năm',feePerYear?money(feePerYear):'—','Cộng các hợp đồng đang hiệu lực đã có sao kê','ins.fees')
    ].join('');
    const cover=row=>row.coverYears===undefined?'<span class="muted">—</span>':row.coverYears===null?insChip('ok','Đến hết hợp đồng'):insChip(row.coverYears<(data.settings.coverDangerYears??1)?'danger':row.coverYears<(data.settings.coverWarnYears??3)?'warn':'ok',`~${insYears(row.coverYears)}`);
    const contractRows=rows.map(row=>`<tr class="invest-row-link" data-ins-report-open="${row.id}" title="Mở hợp đồng"><td><b>${esc(row.name)}</b><small>${esc(row.insured)}${row.coInsured?.length?` + ${esc(row.coInsured.join(', '))}`:''}${row.status!=='active'?` · ${insStatusText[row.status]}`:''}</small></td><td class="num-col">${money(row.paid)}${row.paidAfterStatement>0?`<small>gồm ${money(row.paidAfterStatement)} nộp sau sao kê</small>`:''}</td><td class="num-col">${row.value!==null?`${money(row.value)}<small>sao kê ${formatDay(row.valueDate)}</small>`:'<span class="muted">chưa có sao kê</span>'}</td><td class="num-col">${row.fees!==null?money(row.fees):'—'}</td><td class="num-col">${ratio(row.feeShare)}</td><td class="num-col">${row.feePerYear?money(row.feePerYear):'—'}</td><td class="num-col">${row.sumAssured?money(row.sumAssured):'—'}</td><td>${cover(row)}</td></tr>`).join('');
    const total=`<tr class="ins-total"><td><b>Tổng cộng</b></td><td class="num-col"><b>${money(totals.paid)}</b></td><td class="num-col"><b>${withStatement.length?money(totals.value):'—'}</b></td><td class="num-col"><b>${withStatement.length?money(totals.fees):'—'}</b></td><td class="num-col"><b>${share!==null?`${share}%`:'—'}</b></td><td class="num-col"><b>${feePerYear?money(feePerYear):'—'}</b></td><td></td><td></td></tr>`;
    const people=report.people.map(person=>`<tr><td><b>${esc(person.insured)}</b><small>${person.count} hợp đồng</small></td><td class="num-col">${money(person.paid)}</td><td class="num-col">${person.withStatement?money(person.value):'—'}</td><td class="num-col">${person.withStatement?money(person.fees):'—'}</td><td class="num-col">${person.withStatement&&person.paidAtStatement?`${Math.round(person.fees/person.paidAtStatement*100)}%`:'—'}</td></tr>`).join('');
    const maxYear=Math.max(...report.years.map(entry=>entry.total),1);
    const years=report.years.length?report.years.map(entry=>`<div class="ins-year-row"><span class="ins-year">${entry.year}</span><div class="ins-year-bar"><span style="width:${Math.max(2,Math.round(entry.total/maxYear*100))}%"></span></div><b>${money(entry.total)}</b><small>${Object.entries(entry.byPerson).map(([name,amount])=>`${esc(name.split(' (')[0])} ${money(amount)}`).join(' · ')}</small></div>`).join(''):'<div class="api-empty">Chưa có khoản phí nào được gán vào hợp đồng.</div>';
    const recon=rows.map(row=>`<tr><td><b>${esc(row.name)}</b></td><td class="num-col">${money(row.paid)}</td><td class="num-col">${money(row.expensed)}${row.recordedFees?`<small>gồm ${money(row.recordedFees)} ghi chi phí từ tài khoản bảo hiểm</small>`:''}</td><td class="num-col">${money(row.booked)}</td><td>${row.bookGap===0?insChip('ok','Khớp'):row.bookGap>0?insChip('warn',`Tính hai lần ${money(row.bookGap)}`):insChip('info',`Chưa ghi ${money(-row.bookGap)}`)}</td></tr>`).join('');
    const accountBalance=data.reconciliation.reduce((total,entry)=>total+(entry.balance||0),0),inAccount=rows.reduce((total,row)=>total+row.booked,0);
    box.innerHTML=`<div class="report-metric-grid">${tiles}</div>
      <section class="health-section"><div class="health-section-head"><h2>Theo hợp đồng ${tip('ins.fees')}</h2><p>Chi phí đã trừ = tiền đã đóng − số dư hiện tại. Bấm một dòng để mở hợp đồng.</p></div><div class="health-table-wrap"><table class="invest-table ins-report-table"><thead><tr><th>Hợp đồng</th><th class="num-col">Đã đóng</th><th class="num-col">Số dư hiện tại</th><th class="num-col">Chi phí đã trừ</th><th class="num-col">% tiền đóng</th><th class="num-col">Chi phí/năm</th><th class="num-col">Số tiền bảo hiểm</th><th>Còn bảo vệ</th></tr></thead><tbody>${contractRows}${total}</tbody></table></div></section>
      <section class="health-section"><div class="health-section-head"><h2>Theo người được bảo hiểm</h2></div><div class="health-table-wrap"><table class="invest-table ins-report-table"><thead><tr><th>Người</th><th class="num-col">Đã đóng</th><th class="num-col">Số dư hiện tại</th><th class="num-col">Chi phí đã trừ</th><th class="num-col">% tiền đóng</th></tr></thead><tbody>${people}</tbody></table></div></section>
      <section class="health-section"><div class="health-section-head"><h2>Tiền đóng theo năm</h2><p>Phí và khoản đóng thêm đã gán vào hợp đồng, theo năm đóng</p></div><div class="ins-years">${years}</div></section>
      <section class="health-section"><div class="health-section-head"><h2>Đối chiếu cách ghi sổ trong Firefly ${tip('ins.recon')}</h2><p>Đã đóng = đã ghi chi phí + còn nằm trong tài khoản “bảo hiểm”</p></div><div class="health-table-wrap"><table class="invest-table ins-report-table"><thead><tr><th>Hợp đồng</th><th class="num-col">Đã đóng</th><th class="num-col">Đã ghi chi phí</th><th class="num-col">Còn trong tài khoản “bảo hiểm”</th><th>Trạng thái</th></tr></thead><tbody>${recon}</tbody></table></div>${accountBalance>0?`<p class="health-note">Tài khoản Firefly “bảo hiểm” đang có ${money(accountBalance)} (${money(inAccount)} theo các hợp đồng). Số này nằm trong Tài sản khác nên vẫn được cộng vào tài sản ròng của Firefly, trong khi bạn không coi tiền bảo hiểm là tài sản.</p>`:''}</section>`;
  }
  function insProjectionHtml(item){
    const projection=state.insProjection?.[item.id]||item.projection;
    if(!item.latestValue)return '<div class="api-empty">Cập nhật giá trị tài khoản theo sao kê gần nhất để dự báo thời gian còn bảo vệ.</div>';
    const controls=`<div class="ins-proj-controls"><label>Lãi giả định (%/năm)<input type="number" id="insProjRate" step="any" min="0" max="30" value="${esc(state.insProjectionInput?.[item.id]?.rate??item.assumedRate??3)}"></label><label>Đóng thêm mỗi năm (đ), từ hôm nay<input type="number" id="insProjTopup" step="1" min="0" value="${esc(state.insProjectionInput?.[item.id]?.topup??0)}"></label><button type="button" class="btn-save-outline" data-ins-action="project" data-id="${item.id}"><i data-lucide="calculator"></i> Tính lại</button></div>`;
    if(!projection||projection.error)return `${controls}<p class="health-note">${esc(projection?.error||'Chưa dự báo được.')}</p>`;
    const [low,assumed]=projection.scenarios,result=scenario=>`<div class="report-metric"><span>${esc(scenario.label)}</span><strong>${scenario.lapse?insYears(scenario.lapse.years):'Đến hết hợp đồng'}</strong><small>${scenario.lapse?`hết giá trị khoảng ${formatDay(scenario.lapse.date)} (tuổi ${scenario.lapse.age})`:'Giá trị tài khoản đủ trừ phí đến cuối thời hạn'}</small></div>`;
    const dates=[...new Set([...low.rows,...assumed.rows].map(row=>row.date))].sort(),at=(scenario,date)=>scenario.rows.find(row=>row.date===date);
    const rows=dates.slice(0,30).map(date=>{const a=at(assumed,date),l=at(low,date),any=a||l;return `<tr><td>${formatDay(date)}</td><td class="num-col">${any.age??'—'}</td><td class="num-col">${l?money(l.value):'hết'}</td><td class="num-col">${a?money(a.value):'hết'}</td><td class="num-col">${money(any.annualCost)}</td></tr>`}).join('');
    return `${controls}<div class="report-metric-grid ins-proj-result">${result(low)}${result(assumed)}</div><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày</th><th class="num-col">Tuổi</th><th class="num-col">Giá trị (${esc(low.label.toLowerCase())})</th><th class="num-col">Giá trị (lãi giả định)</th><th class="num-col">Khấu trừ cả năm</th></tr></thead><tbody>${rows||'<tr><td colspan="5" class="api-empty">Hết giá trị trong chưa đầy một năm.</td></tr>'}</tbody></table></div><p class="health-note">Tính từ sao kê ${formatDay(projection.asOf)} (${money(projection.startValue)}). Chi phí rủi ro theo ${esc(projection.calibration.source)}${projection.calibration.scale!==1?`, hệ số ${numberText(projection.calibration.scale,2)}`:''}. ${projection.scheduledCount?`Đã cộng ${projection.scheduledCount} kỳ phí bắt buộc còn lại (trừ phí ban đầu). `:''}Chỉ là ước tính: chi phí thật còn phụ thuộc thẩm định và công bố của công ty bảo hiểm.</p>`;
  }
  // Thuộc tính để bấm một giao dịch đã gán mở Ghi chép thu chi: chỉ khi giao dịch nằm ở hồ sơ đang xem và có tài khoản của hồ sơ đó.
  function insTxnTarget(payment,data){
    const own=payment.profileId===data.currentProfileId,account=[payment.sourceId,payment.destinationId].find(id=>state.assets.some(asset=>String(asset.id)===String(id)));
    return payment.found&&own&&account?`data-ins-action="open-txn" data-txn="${payment.id}" data-account="${account}"`:'';
  }
  const insDayDiff=(from,to)=>Math.round((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/86400000);
  // Lịch đóng phí theo kỳ (server dựng trong insurance.js, trường periods): mỗi kỳ một dòng, ngày đóng bấm được để mở giao dịch trong Ghi chép thu chi.
  // Mọi giao dịch đã gán (kể cả bút toán ghi chi phí, bản sao, rút về) nằm trong mục thu gọn bên dưới để gán/bỏ gán.
  function insScheduleSection(item,data){
    const today=data.asOf,periods=item.periods||[],premium=Number(item.premiumAmount)||0;
    state.insPeriodsAll=state.insPeriodsAll||{};state.insLinksOpen=state.insLinksOpen||{};
    const ordered=[...periods].reverse(),expanded=Boolean(state.insPeriodsAll[item.id]),shown=expanded?ordered:ordered.slice(0,12),next=periods.find(period=>!period.payments.length&&period.graceEnd>=today);
    const status=period=>{
      if(period.payments.length)return period.enforced&&premium>0&&period.paid<premium?insChip('warn',`Thiếu ${money(premium-period.paid)}`):insChip('ok','Đã đóng');
      if(!period.enforced)return insChip('',period.date<today?'Không đóng':'Tùy chọn');
      if(period.graceEnd<today)return insChip('danger','Chưa đóng');
      if(period.date<=today)return insChip('warn',`Ân hạn đến ${formatDay(period.graceEnd)}`);
      return insChip('','Chưa đến hạn');
    };
    const paidOn=period=>period.payments.length?period.payments.map(payment=>{
      const diff=insDayDiff(period.date,payment.date),when=diff===0?'đúng hạn':diff<0?`sớm ${-diff} ngày`:`sau hạn ${diff} ngày`,target=insTxnTarget(payment,data);
      const title=esc(`${insLinkKindText[payment.kind]} · ${payment.description||'(không diễn giải)'} · ${money(payment.amount)} · ${when}${payment.profileId!==item.profileId?` · ${insProfileName(payment.profileId)}`:''}`);
      return target?`<button type="button" class="ins-pay-link" ${target} title="${title} · bấm để xem trong Ghi chép thu chi">${formatDay(payment.date)}</button>`:`<span title="${title}">${formatDay(payment.date)}</span>`;
    }).join(', '):'—';
    const row=period=>`<tr class="${period===next?'ins-period-next':''}${!period.payments.length&&!period.enforced?' ins-period-muted':''}"><td data-label="Kỳ"><b>${item.premiumPeriod==='year'?`Năm ${period.policyYear}`:formatDay(period.date)}</b></td><td data-label="Hạn đóng">${formatDay(period.date)}</td><td data-label="Ngày đóng"${period.payments.length?'':' class="ins-empty"'}>${paidOn(period)}</td><td class="num-col${period.paid||(period===next&&period.enforced&&premium)?'':' ins-empty'}" data-label="Số tiền">${period.paid?money(period.paid):period===next&&period.enforced&&premium?`<span class="muted">${money(premium)}</span>`:'—'}</td><td>${status(period)}</td></tr>`;
    const mandatory=periods.filter(period=>period.enforced&&period.date<=today),paidCount=mandatory.filter(period=>period.payments.length).length,missed=mandatory.some(period=>!period.payments.length&&period.graceEnd<today);
    const summary=`<div class="ins-tl-summary">${mandatory.length?insChip(paidCount===mandatory.length?'ok':missed?'danger':'warn',`Đã đóng ${paidCount}/${mandatory.length} kỳ bắt buộc đến hạn`):''}<span>Tổng đã đóng ${money(item.paid)}</span>${next?`<span>Kỳ tiếp theo ${formatDay(next.date)}${next.enforced?`, còn ${Math.max(0,insDayDiff(today,next.date))} ngày`:' (linh hoạt)'}</span>`:''}</div>`;
    const table=periods.length?`<div class="health-table-wrap"><table class="invest-table ins-periods"><thead><tr><th>Kỳ</th><th>Hạn đóng</th><th>Ngày đóng</th><th class="num-col">Số tiền</th><th>Trạng thái</th></tr></thead><tbody>${shown.map(row).join('')}</tbody></table></div>${periods.length>12?`<button type="button" class="health-link-btn" data-ins-action="periods-more">${expanded?'Chỉ xem 12 kỳ gần nhất':`Xem thêm ${periods.length-12} kỳ cũ hơn`}</button>`:''}`:'<div class="api-empty">Hợp đồng không có kỳ phí cố định.</div>';
    const links=item.payments,open=state.insLinksOpen[item.id]??!periods.length;
    const linkRow=payment=>{const target=insTxnTarget(payment,data);return `<tr ${target?`class="invest-row-link" ${target} title="Xem trong Ghi chép thu chi"`:''}><td>${payment.date?formatDay(payment.date):'—'}</td><td>${esc(insLinkKindText[payment.kind])}${payment.profileId!==item.profileId?` · ${esc(insProfileName(payment.profileId))}`:''}</td><td>${payment.found?esc(payment.description||'(không diễn giải)'):'<span class="neg">Không còn trong Firefly</span>'}</td><td class="num-col">${payment.found?money(payment.amount):'—'}</td><td class="num-col"><button type="button" class="invest-row-del" data-ins-action="unlink" data-link="${payment.linkId}" title="Bỏ gán giao dịch này"><i data-lucide="unlink"></i></button></td></tr>`};
    const linked=links.length?`<details class="ins-links-detail" data-id="${item.id}" ${open?'open':''}><summary>Giao dịch đã gán (${links.length}) <small>gồm cả bút toán ghi chi phí và bản sao, bấm một dòng để xem trong Ghi chép thu chi</small></summary><div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày</th><th>Loại</th><th>Diễn giải</th><th class="num-col">Số tiền</th><th></th></tr></thead><tbody>${links.map(linkRow).join('')}</tbody></table></div></details>`:'<div class="api-empty">Chưa gán giao dịch nào. Bấm “Gán giao dịch” để chọn các khoản phí đã ghi trong Firefly.</div>';
    return `<section class="invest-detail-section"><h3>Lịch đóng phí <small>kỳ ghép với lần đóng trong khoảng ${data.settings.earlyPayDays} ngày trước đến hết ân hạn · bấm ngày đóng để xem giao dịch</small></h3>${summary}${table}${linked}</section>`;
  }
  // Đối chiếu từng sao kê thường niên với điều khoản hợp đồng (server tính trong insurance.js, hàm audit).
  function insAuditSection(item){
    const rows=item.audit||[];
    const body=rows.length?rows.map(row=>`<div class="ins-audit"><h4>Kỳ ${formatDay(row.periodStart)} – ${formatDay(row.asOf)}</h4>${row.checks.map(check=>`<div class="ins-audit-row">${insChip(check.level,insLevelText[check.level])}<span>${esc(check.text)}</span></div>`).join('')}</div>`).join(''):'<div class="api-empty">Chưa có sao kê thường niên. Bấm “Cập nhật giá trị”, mở mục “Sao kê thường niên” và nhập số trên bảng thông tin của công ty bảo hiểm để đối chiếu với hợp đồng.</div>';
    return `<section class="invest-detail-section"><h3>Đối chiếu sao kê với hợp đồng <small>công ty bảo hiểm có thực hiện đúng điều khoản không</small></h3>${body}</section>`;
  }
  function insDetailHtml(item,data){
    const life=item.kind==='life',today=data.asOf,gap=item.valueGap;
    const coverText=item.cover?(item.cover.years===null?'Đến hết hợp đồng':insYears(item.cover.years)):'—',coverNote=item.cover?(item.cover.years===null?'Giá trị tài khoản đủ trừ phí (ước tính)':`đến khoảng ${formatDay(item.cover.lapseDate)} · lãi giả định ${item.assumedRate??3}%${item.projectionAssumesPremiums?' · đã tính các kỳ phí bắt buộc còn lại':''}`):life?'Cần sao kê giá trị tài khoản':'Chỉ tính cho hợp đồng có tài khoản giá trị';
    const dueText=item.due?formatDay(item.due.date):'—',dueNote=item.due?(item.due.state==='grace'?`Quá hạn, còn ${item.due.lapseIn} ngày ân hạn`:`Còn ${item.due.daysLeft} ngày`):item.phase==='flexible'?'Đóng linh hoạt, không có kỳ bắt buộc':item.status!=='active'?insStatusText[item.status]:'Không có kỳ phí cố định';
    const metrics=[
      insMetric('Đã đóng',money(item.paid),`${item.payments.filter(payment=>payment.found&&['premium','topup'].includes(payment.kind)).length} lần đóng${item.paidAfterStatement>0?` · ${money(item.paidAfterStatement)} nộp sau ngày sao kê`:''}`,'ins.paid'),
      insMetric('Số dư hiện tại',item.latestValue?money(item.latestValue.value):'—',item.latestValue?`Sao kê ${formatDay(item.latestValue.asOf)} · không tính vào tài sản`:'Chưa có sao kê','ins.value'),
      insMetric('Chi phí đã bị trừ',item.fees!==null?money(item.fees):'—',item.fees!==null?`${item.feeShare!==null?`${Math.round(item.feeShare*100)}% tiền đóng`:''}${item.feePerYear?` · khoảng ${money(item.feePerYear)}/năm`:''}`:'Cần sao kê giá trị','ins.fees'),
      insMetric('Còn bảo vệ',coverText,coverNote,'ins.cover')
    ].join('');
    const actions=`<div class="invest-actions"><button type="button" class="btn-save" data-ins-action="link" data-id="${item.id}"><i data-lucide="link"></i> Gán giao dịch</button>${life?`<button type="button" class="btn-save-outline" data-ins-action="value" data-id="${item.id}"><i data-lucide="file-text"></i> Cập nhật giá trị</button>`:''}<button type="button" class="health-link-btn" data-ins-action="edit" data-id="${item.id}"><i data-lucide="pencil"></i> Sửa hợp đồng</button><button type="button" class="health-link-btn ins-danger" data-ins-action="delete" data-id="${item.id}"><i data-lucide="trash-2"></i> Xóa hợp đồng</button></div>`;
    const alerts=item.attention.length?`<div class="ins-alerts">${item.attention.map(entry=>`<div>${insChip(entry.level,insLevelText[entry.level])}<span>${esc(entry.text)}</span></div>`).join('')}</div>`:'';
    const ledgerAccount=item.accountId?(item.profileId===data.currentProfileId?state.assets.find(asset=>String(asset.id)===item.accountId)?.name:null)||`#${item.accountId}`:'—';
    const info=[['Bên mua',item.policyholder||'—'],['Người được bảo hiểm',`${item.insured}${item.insuredBirth?` · sinh ${formatDay(item.insuredBirth)}`:''}`],['Người thụ hưởng',item.beneficiary||'—'],['Hiệu lực',formatDay(item.startDate)],['Hết hạn',formatDay(item.endDate)],['Năm hợp đồng hiện tại',item.policyYear?`Năm ${item.policyYear}`:'—'],['Giai đoạn',`${insPhaseText[item.phase]}${item.mandatoryUntil?` (bắt buộc đến ${formatDay(item.mandatoryUntil)})`:''}`],['Phí',insPremiumText(item)],['Ân hạn',item.graceDays?`${item.graceDays} ngày`:'—'],['Số tiền bảo hiểm',item.sumAssured?money(item.sumAssured):'—'],['Hồ sơ ghi sổ',insProfileName(item.profileId)],['Tài khoản Firefly',ledgerAccount],[item.phase==='renewal'?'Tái tục tiếp theo':'Kỳ phí tiếp theo',`${dueText} · ${dueNote}`]];
    const statements=item.statements.length?`<div class="health-table-wrap"><table class="invest-table"><thead><tr><th>Ngày sao kê</th><th class="num-col">Giá trị tài khoản</th><th class="num-col">Khấu trừ trong năm</th><th class="num-col">Lãi ghi có</th><th>Ghi chú</th><th></th></tr></thead><tbody>${item.statements.map(row=>`<tr><td>${formatDay(row.asOf)}</td><td class="num-col">${money(row.value)}</td><td class="num-col">${row.chargesYear===null?'—':money(row.chargesYear)}</td><td class="num-col">${row.creditedYear===null?'—':money(row.creditedYear)}</td><td>${esc(row.note)}</td><td class="num-col"><button type="button" class="invest-row-del" data-ins-action="del-value" data-value="${row.id}" title="Xóa sao kê này"><i data-lucide="trash-2"></i></button></td></tr>`).join('')}</tbody></table></div>`:'<div class="api-empty">Chưa có sao kê. Lấy giá trị tài khoản hợp đồng trên website hoặc app của công ty bảo hiểm rồi bấm “Cập nhật giá trị”.</div>';
    const text=(value,label)=>value?`<section class="invest-detail-section"><h3>${label}</h3><p class="ins-text">${esc(value)}</p></section>`:'';
    return `<div class="invest-detail-head"><button type="button" class="health-link-btn" data-ins-action="back"><i data-lucide="arrow-left"></i> Tất cả hợp đồng bảo hiểm</button></div><div class="invest-detail-title"><span class="invest-icon ins-${item.kind}"><i data-lucide="${insIconName[item.kind]}"></i></span><div><h2>${esc(item.name)}</h2><small>${esc([insKindText[item.kind],item.insurer,item.policyNo].filter(Boolean).join(' · '))}</small></div><div class="ins-chips">${insChips(item)}</div></div>${alerts}<div class="report-metric-grid">${metrics}</div>${actions}<section class="invest-detail-section"><h3>Thông tin hợp đồng</h3><dl class="ins-info">${info.map(([label,value])=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></section>${insScheduleSection(item,data)}${insBenefitsSection(item)}${life?`<section class="invest-detail-section"><h3>Giá trị tài khoản theo sao kê</h3>${statements}</section>${insAuditSection(item)}<section class="invest-detail-section" id="insProjection"><h3>Dự báo thời gian còn bảo vệ ${tip('ins.cover')}</h3>${insProjectionHtml(item)}</section>`:''}${text(item.benefitsText,'Quyền lợi chính')}${text(item.notes,'Ghi chú')}`;
  }
  function renderInsuranceDetail(){
    const data=state.insurance,box=$('#insuranceDetail'),item=state.insuranceDetailId&&data?insContract(state.insuranceDetailId):null;
    if(!item){if(state.insuranceDetailId&&data){showInsuranceList();return}box.hidden=true;$('#insuranceContent').hidden=false;return}
    $('#insuranceContent').hidden=true;box.hidden=false;box.innerHTML=insDetailHtml(item,data);lucide.createIcons();
  }
  function showInsuranceDetail(id){state.insuranceDetailId=String(id);history.replaceState(null,'',`#insurance-${id}`);renderInsuranceDetail();$('.pages')?.scrollTo?.({top:0})}
  function showInsuranceList(){state.insuranceDetailId=null;$('#insuranceDetail').hidden=true;$('#insuranceContent').hidden=false;history.replaceState(null,'','#insurance');renderInsuranceDetail()}
  function openInsuranceTab(){$('#nav-wallet').click();$('.w-tab[data-wtarget="insurance"]').click()}
  async function loadInsurance(){
    try{const [result,assets]=await Promise.all([api('/insurance'),api('/accounts?type=asset')]);state.insurance=result.data;state.assets=assets.data;state.insProjection={};state.loadedAt.insurance=Date.now();renderInsurance()}
    catch(error){$('#insuranceSummary').innerHTML=`<div class="api-empty api-error">${esc(error.message)}</div>`;toast(`Không tải được dữ liệu bảo hiểm: ${error.message}`,true)}
  }
  // Dự báo thử với lãi suất và số tiền đóng thêm mỗi năm do người dùng nhập.
  async function runInsuranceProjection(id){
    const rate=$('#insProjRate').value,topup=$('#insProjTopup').value;
    try{
      const result=await api(`/insurance/contracts/${id}/projection?rate=${encodeURIComponent(rate)}&topup=${encodeURIComponent(topup)}`);
      state.insProjection[id]=result.data;(state.insProjectionInput||(state.insProjectionInput={}))[id]={rate,topup};
      $('#insProjection').innerHTML=`<h3>Dự báo thời gian còn bảo vệ ${tip('ins.cover')}</h3>${insProjectionHtml(insContract(id))}`;lucide.createIcons();
    }catch(error){toast(error.message,true)}
  }
  // Hộp thoại thêm/sửa hợp đồng
  function syncInsuranceForm(){$('#insAdvanced').hidden=$('#insKind').value!=='life'}
  function openInsuranceModal(id=null){
    const data=state.insurance;if(!data)return;
    const item=id?insContract(id):null,set=(selector,value)=>{$(selector).value=value??''};
    state.insuranceModal={id:item?.id||null};$('#insuranceModalTitle').textContent=item?'Sửa hợp đồng bảo hiểm':'Thêm hợp đồng bảo hiểm';
    set('#insKind',item?.kind||'life');set('#insStatus',item?.status||'active');set('#insName',item?.name);set('#insInsurer',item?.insurer);set('#insPolicyNo',item?.policyNo);
    set('#insPolicyholder',item?.policyholder);set('#insInsured',item?.insured);set('#insBirth',item?.insuredBirth);set('#insBeneficiary',item?.beneficiary);set('#insStart',item?.startDate);set('#insEnd',item?.endDate);
    set('#insPremium',item?.premiumAmount||'');set('#insPeriod',item?.premiumPeriod||'year');set('#insAnchor',item&&item.anchorDate!==item.startDate?item.anchorDate:'');set('#insGrace',item?.graceDays||'');set('#insMandatory',item?.mandatoryYears??'');set('#insSum',item?.sumAssured||'');
    $('#insProfile').innerHTML=data.profiles.map(profile=>`<option value="${esc(profile.id)}">${esc(profile.name)}</option>`).join('');set('#insProfile',item?.profileId||data.currentProfileId);
    const assets=state.assets.filter(asset=>asset.active),known=assets.some(asset=>String(asset.id)===String(item?.accountId));
    $('#insAccount').innerHTML=`<option value="">Không dùng tài khoản riêng</option>${assets.map(asset=>`<option value="${esc(asset.id)}">${esc(asset.name)}</option>`).join('')}${item?.accountId&&!known?`<option value="${esc(item.accountId)}">Tài khoản #${esc(item.accountId)}</option>`:''}`;set('#insAccount',item?.accountId||'');
    set('#insOpening',item?.openingCost||'');
    set('#insRate',item?.assumedRate??'');set('#insAdmin',item?.adminFeeMonth||'');set('#insGuarantee',(item?.guarantee||[]).join(', '));set('#insInitialFees',(item?.initialFees||[]).join(', '));set('#insCosts',(item?.costSchedule||[]).map(([age,cost])=>`${age} ${cost}`).join('\n'));
    set('#insBenefits',item?.benefitsText);set('#insNotes',item?.notes);syncInsuranceForm();$('#insAdvanced').open=Boolean(item?.costSchedule?.length);
    $('#insuranceModal').classList.add('open');$('#insName').focus();
  }
  const closeInsuranceModal=()=>{state.insuranceModal=null;$('#insuranceModal').classList.remove('open')};
  async function saveInsurance(){
    const modal=state.insuranceModal;if(!modal)return;
    const val=selector=>$(selector).value.trim();
    const payload={kind:$('#insKind').value,status:$('#insStatus').value,name:val('#insName'),insurer:val('#insInsurer'),policyNo:val('#insPolicyNo'),policyholder:val('#insPolicyholder'),insured:val('#insInsured'),insuredBirth:val('#insBirth'),beneficiary:val('#insBeneficiary'),startDate:val('#insStart'),endDate:val('#insEnd'),premiumAmount:val('#insPremium'),premiumPeriod:$('#insPeriod').value,anchorDate:val('#insAnchor'),graceDays:val('#insGrace'),mandatoryYears:val('#insMandatory'),sumAssured:val('#insSum'),profileId:$('#insProfile').value,accountId:$('#insAccount').value,openingCost:val('#insOpening'),asset:0,assumedRate:val('#insRate'),adminFeeMonth:val('#insAdmin'),guarantee:val('#insGuarantee'),initialFees:val('#insInitialFees'),costSchedule:$('#insCosts').value,benefits:$('#insBenefits').value.trim(),notes:$('#insNotes').value.trim()};
    const button=$('#confirmInsurance');button.disabled=true;
    try{await api(modal.id?`/insurance/contracts/${modal.id}`:'/insurance/contracts',{method:modal.id?'PUT':'POST',body:JSON.stringify(payload)});closeInsuranceModal();toast('Đã lưu hợp đồng bảo hiểm.');await loadInsurance()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  // Hộp thoại cập nhật giá trị tài khoản theo sao kê
  function openInsuranceValueModal(id){
    const item=insContract(id);if(!item)return;state.insuranceValueFor=item.id;
    $('#insuranceValueSummary').innerHTML=`<div><b>${esc(item.name)}</b></div><dl><div><dt>Sao kê gần nhất</dt><dd>${item.latestValue?`${money(item.latestValue.value)} · ${formatDay(item.latestValue.asOf)}`:'Chưa có'}</dd></div><div><dt>Giá vốn ghi sổ</dt><dd>${money(item.booked)}</dd></div></dl>`;
    $('#insValueDate').value=isoDate();['#insValueAmount','#insValueCharges','#insValueCredited','#insValueNote','#insValueStart','#insValueOpening','#insValuePremium','#insValueInitialFee','#insValueAllocated','#insValueUnpaid','#insValueRisk','#insValueAdmin'].forEach(selector=>{$(selector).value=''});$('.ins-statement-detail').open=false;
    $('#insuranceValueModal').classList.add('open');$('#insValueAmount').focus();
  }
  const closeInsuranceValueModal=()=>{state.insuranceValueFor=null;$('#insuranceValueModal').classList.remove('open')};
  async function saveInsuranceValue(){
    const id=state.insuranceValueFor;if(!id)return;const button=$('#confirmInsuranceValue');button.disabled=true;
    try{await api(`/insurance/contracts/${id}/values`,{method:'POST',body:JSON.stringify({asOf:$('#insValueDate').value,value:$('#insValueAmount').value,chargesYear:$('#insValueCharges').value,creditedYear:$('#insValueCredited').value,note:$('#insValueNote').value.trim(),periodStart:$('#insValueStart').value,opening:$('#insValueOpening').value,premium:$('#insValuePremium').value,initialFee:$('#insValueInitialFee').value,allocated:$('#insValueAllocated').value,unpaid:$('#insValueUnpaid').value,riskCost:$('#insValueRisk').value,adminCost:$('#insValueAdmin').value})});closeInsuranceValueModal();toast('Đã lưu giá trị tài khoản.');await loadInsurance()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  // Hộp thoại gán giao dịch Firefly (của hồ sơ đang xem) vào hợp đồng
  const insLinkRows=()=>{
    const link=state.insuranceLink,query=plainText($('#insuranceLinkSearch').value);
    const rows=link.items.filter(item=>!query||plainText(`${item.description} ${item.category} ${item.date} ${item.amount} ${item.sourceName} ${item.destinationName}`).includes(query));
    $('#insuranceLinkList').innerHTML=rows.length?rows.map(item=>`<label class="ins-link-row"><input type="checkbox" data-ins-pick="${item.id}" ${link.selected.has(item.id)?'checked':''}><span class="ins-link-main"><b>${esc(item.description||'(không diễn giải)')}</b><small>${formatDay(item.date)} · ${esc(item.sourceName)} → ${esc(item.destinationName)}${item.category?` · ${esc(item.category)}`:''}</small></span><span class="ins-link-amount">${money(item.amount)}</span><select data-ins-kind="${item.id}">${Object.entries(insLinkKindText).map(([key,label])=>`<option value="${key}" ${(link.kinds.get(item.id)||item.suggest)===key?'selected':''}>${label}</option>`).join('')}</select></label>`).join(''):'<div class="api-empty">Không có giao dịch phù hợp chưa gán.</div>';
  };
  async function openInsuranceLinkModal(id){
    const item=insContract(id);if(!item)return;
    try{
      const result=await api('/insurance/candidates');
      state.insuranceLink={contractId:item.id,items:result.data,selected:new Set(),kinds:new Map()};
      $('#insuranceLinkTitle').textContent=`Gán giao dịch vào “${item.name}”`;$('#insuranceLinkSearch').value='';insLinkRows();
      $('#insuranceLinkHint').textContent=`Hồ sơ đang xem: ${insProfileName(state.insurance.currentProfileId)}. Có ${result.data.length} giao dịch có vẻ là phí bảo hiểm và chưa gán hợp đồng nào. Gán không sửa giao dịch trong Firefly. Đổi hồ sơ ở góc trên để gán giao dịch của hồ sơ khác.`;
      $('#insuranceLinkModal').classList.add('open');
    }catch(error){toast(error.message,true)}
  }
  const closeInsuranceLinkModal=()=>{state.insuranceLink=null;$('#insuranceLinkModal').classList.remove('open')};
  async function saveInsuranceLinks(){
    const link=state.insuranceLink;if(!link)return;
    const items=[...link.selected].map(id=>({txnId:id,kind:link.kinds.get(id)||link.items.find(item=>item.id===id).suggest}));
    if(!items.length){toast('Chọn ít nhất một giao dịch.',true);return}
    const button=$('#confirmInsuranceLink');button.disabled=true;
    try{await api(`/insurance/contracts/${link.contractId}/links`,{method:'POST',body:JSON.stringify({items})});closeInsuranceLinkModal();toast(`Đã gán ${items.length} giao dịch.`);await loadInsurance()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  // Hộp thoại thêm/sửa một quyền lợi trong bảng quyền lợi
  function openInsuranceBenefitModal(contractId,benefitId=null){
    const contract=insContract(contractId);if(!contract)return;
    const benefit=benefitId?contract.benefits.find(entry=>String(entry.id)===String(benefitId)):null,set=(selector,value)=>{$(selector).value=value??''};
    state.insuranceBenefitModal={contractId:contract.id,id:benefit?.id||null};$('#insuranceBenefitTitle').textContent=benefit?'Sửa quyền lợi':'Thêm quyền lợi';
    $('#benCategory').innerHTML=Object.entries(insBenefitCategoryText).map(([key,label])=>`<option value="${key}">${label}</option>`).join('');
    $('#benInsuredList').innerHTML=[...new Set([contract.insured,...(contract.coInsured||[]),...state.insurance.people])].map(name=>`<option value="${esc(name)}"></option>`).join('');
    set('#benName',benefit?.name);set('#benCategory',benefit?.category||'death');set('#benProduct',benefit?.product);set('#benInsured',benefit?.insured||contract.insured);
    set('#benAmount',benefit?.amount??'');set('#benBasis',benefit?.basis);set('#benConditions',benefit?.conditions);set('#benWaiting',benefit?.waitingDays??'');set('#benEnd',benefit?.endDate);
    set('#benMax',benefit?.maxCount??'');set('#benUsed',benefit?.usedCount||'');set('#benBirth',benefit?.insuredBirth);$('#benChild').checked=Boolean(benefit?.childAdjust);$('#benHeadline').checked=Boolean(benefit?.headline);set('#benNotes',benefit?.notes);
    $('#insuranceBenefitModal').classList.add('open');$('#benName').focus();
  }
  const closeInsuranceBenefitModal=()=>{state.insuranceBenefitModal=null;$('#insuranceBenefitModal').classList.remove('open')};
  async function saveInsuranceBenefit(){
    const modal=state.insuranceBenefitModal;if(!modal)return;const val=selector=>$(selector).value.trim();
    const payload={name:val('#benName'),category:$('#benCategory').value,product:val('#benProduct'),insured:val('#benInsured'),amount:val('#benAmount'),basis:val('#benBasis'),conditions:$('#benConditions').value.trim(),waitingDays:val('#benWaiting'),endDate:val('#benEnd'),maxCount:val('#benMax'),usedCount:val('#benUsed'),insuredBirth:val('#benBirth'),childAdjust:$('#benChild').checked,headline:$('#benHeadline').checked,notes:$('#benNotes').value.trim()};
    const button=$('#confirmInsuranceBenefit');button.disabled=true;
    try{await api(modal.id?`/insurance/benefits/${modal.id}`:`/insurance/contracts/${modal.contractId}/benefits`,{method:modal.id?'PUT':'POST',body:JSON.stringify(payload)});closeInsuranceBenefitModal();toast('Đã lưu quyền lợi.');await loadInsurance()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  }
  async function insuranceAction(event){
    const target=event.target.closest('[data-ins-action]');if(!target)return;
    const action=target.dataset.insAction,id=target.dataset.id||state.insuranceDetailId;
    if(action==='open'){showInsuranceDetail(id);return}
    if(action==='back'){showInsuranceList();return}
    if(action==='link')return openInsuranceLinkModal(id);
    if(action==='value')return openInsuranceValueModal(id);
    if(action==='edit')return openInsuranceModal(id);
    if(action==='project')return runInsuranceProjection(id);
    if(action==='open-txn'){openTransactionInHistory(target.dataset.txn,target.dataset.account);return}
    if(action==='periods-more'){state.insPeriodsAll=state.insPeriodsAll||{};state.insPeriodsAll[id]=!state.insPeriodsAll[id];renderInsuranceDetail();return}
    if(action==='benefit-add')return openInsuranceBenefitModal(target.dataset.contract);
    if(action==='benefit-edit')return openInsuranceBenefitModal(target.dataset.contract,target.dataset.id);
    try{
      if(action==='benefit-use'){const benefit=insContract(state.insuranceDetailId)?.benefits.find(entry=>String(entry.id)===String(target.dataset.id));if(!benefit)return;if(benefit.usedCount>=benefit.maxCount){toast('Quyền lợi này đã dùng hết số lần tối đa.',true);return}if(!confirm(`Ghi nhận đã dùng thêm 1 lần quyền lợi “${benefit.name}”? (${benefit.usedCount} → ${benefit.usedCount+1}/${benefit.maxCount})`))return;await api(`/insurance/benefits/${benefit.id}`,{method:'PUT',body:JSON.stringify({usedCount:benefit.usedCount+1})});toast('Đã ghi nhận.')}
      else if(action==='benefit-del'){if(!confirm('Xóa quyền lợi này khỏi bảng?'))return;await api(`/insurance/benefits/${target.dataset.id}`,{method:'DELETE'});toast('Đã xóa quyền lợi.')}
      else
      if(action==='delete'){const item=insContract(id);if(!confirm(`Xóa hợp đồng “${item?.name||''}”? Các sao kê và giao dịch đã gán cũng bị xóa khỏi app (giao dịch trong Firefly không bị ảnh hưởng).`))return;await api(`/insurance/contracts/${id}`,{method:'DELETE'});toast('Đã xóa hợp đồng.');state.insuranceDetailId=null;history.replaceState(null,'','#insurance')}
      else if(action==='unlink'){await api(`/insurance/links/${target.dataset.link}`,{method:'DELETE'});toast('Đã bỏ gán giao dịch.')}
      else if(action==='del-value'){if(!confirm('Xóa sao kê giá trị này?'))return;await api(`/insurance/values/${target.dataset.value}`,{method:'DELETE'});toast('Đã xóa sao kê.')}
      else return;
      await loadInsurance();
    }catch(error){toast(error.message,true)}
  }
  $('#wc-insurance').addEventListener('click',insuranceAction);
  $('#wc-insurance').addEventListener('toggle',event=>{const box=event.target;if(box.matches?.('.ins-links-detail')){state.insLinksOpen=state.insLinksOpen||{};state.insLinksOpen[box.dataset.id]=box.open}},true);
  $('#insuranceReport').addEventListener('click',event=>{const row=event.target.closest('[data-ins-report-open]');if(row)openInsuranceContract(row.dataset.insReportOpen)});
  $('#wc-insurance').addEventListener('keydown',event=>{const card=event.target.closest('[data-ins-action="open"]');if(card&&card===event.target&&(event.key==='Enter'||event.key===' ')){event.preventDefault();showInsuranceDetail(card.dataset.id)}});
  $('#refreshInsurance').addEventListener('click',async()=>{const button=$('#refreshInsurance');button.disabled=true;try{await api('/refresh',{method:'POST'});invalidateLoaded();await loadInsurance()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#openAddInsurance').addEventListener('click',async()=>{if(!state.insurance)await loadInsurance();openInsuranceModal()});
  $('#insKind').addEventListener('change',syncInsuranceForm);
  $('#closeInsurance').addEventListener('click',closeInsuranceModal);$('#cancelInsurance').addEventListener('click',closeInsuranceModal);$('#confirmInsurance').addEventListener('click',saveInsurance);
  $('#closeInsuranceBenefit').addEventListener('click',closeInsuranceBenefitModal);$('#cancelInsuranceBenefit').addEventListener('click',closeInsuranceBenefitModal);$('#confirmInsuranceBenefit').addEventListener('click',saveInsuranceBenefit);
  $('#closeInsuranceValue').addEventListener('click',closeInsuranceValueModal);$('#cancelInsuranceValue').addEventListener('click',closeInsuranceValueModal);$('#confirmInsuranceValue').addEventListener('click',saveInsuranceValue);
  $('#closeInsuranceLink').addEventListener('click',closeInsuranceLinkModal);$('#cancelInsuranceLink').addEventListener('click',closeInsuranceLinkModal);$('#confirmInsuranceLink').addEventListener('click',saveInsuranceLinks);
  $('#insuranceLinkSearch').addEventListener('input',()=>state.insuranceLink&&insLinkRows());
  $('#insuranceLinkList').addEventListener('change',event=>{
    const link=state.insuranceLink;if(!link)return;
    const pick=event.target.closest('[data-ins-pick]'),kind=event.target.closest('[data-ins-kind]');
    if(pick){if(pick.checked)link.selected.add(pick.dataset.insPick);else link.selected.delete(pick.dataset.insPick)}
    if(kind){link.kinds.set(kind.dataset.insKind,kind.value)}
  });
  async function load(force=false) {
    const activePage=$('.page.active')?.id;
    const pageKey=String(activePage||'page-dashboard').replace(/^page-/,'');if(!force&&Date.now()-(state.loadedAt[pageKey]||0)<30_000)return;
    if(activePage==='page-reports'){try{const assets=await api('/accounts?type=asset');state.assets=assets.data;state.loadedAt.reports=Date.now();renderTransactionAccountOptions();lucide.createIcons()}catch(error){toast(`Không kết nối được Firefly: ${error.message}`,true)}return}
    if(activePage==='page-settings'){await loadSettings();state.loadedAt.settings=Date.now();return}
    if(activePage==='page-bills'){await loadBills();lucide.createIcons();return}
    if(activePage==='page-transactions'){try{const range=txnRange(),accountId=$('#txnAccountFilter').value,[a,d,h]=await Promise.all([api('/accounts?type=asset'),api('/accounts?type=liabilities'),api(`/transactions?start=${range.start}&end=${range.end}${accountId?`&accountId=${accountId}`:''}`),ensureCategoryTaxonomy()]);state.assets=a.data;state.debts=d.data;state.txns=h.data;state.txnPage=1;state.loadedAt.transactions=Date.now();renderTransactionAccountOptions();renderTransactions();lucide.createIcons()}catch(error){toast(`Không kết nối được Firefly: ${error.message}`,true)}return}
    if(activePage==='page-wallet'){try{const [a,d,s]=await Promise.all([api('/accounts?type=asset'),api('/accounts?type=liabilities'),api('/accounts?type=savings')]);state.assets=a.data;state.debts=d.data;state.savings=s.data;state.loadedAt.wallet=Date.now();renderTransactionAccountOptions();renderAccounts();renderSavings();lucide.createIcons()}catch(error){toast(`Không kết nối được Firefly: ${error.message}`,true)}return}
    loadBudgetAlerts();
    try { const month=$('#txnMonth').value,range=historyRange(),[result]=await Promise.all([api(`/dashboard?month=${month}&historyStart=${range.start}&historyEnd=${range.end}`),ensureCategoryTaxonomy()]),dashboard=result.data;state.assets=dashboard.assets;state.debts=dashboard.liabilities;state.savings=dashboard.savings;state.monthTxns=dashboard.monthTransactions;state.txns=dashboard.historyTransactions;state.previousTxns=dashboard.previousTransactions;state.previousNetWorth=dashboard.previousSummary.netWorth;state.cashflow=dashboard.cashflow;state.fullLoaded=true;state.loadedAt.dashboard=state.loadedAt.wallet=state.loadedAt.transactions=Date.now();renderTransactionAccountOptions();if(state.categories.length)renderCategories();renderAccounts();renderSavings();renderTransactions();loadHomeHealth();lucide.createIcons(); }
    catch(e){ toast(`Không kết nối được Firefly: ${e.message}`,true); $$('[data-api-content]').forEach(n=>n.innerHTML=`<div class="api-empty api-error">${esc(e.message)}</div>`); }
  }
  function transactionUiType(transaction){const tag=(transaction.tags||[]).map(String).find(item=>item.startsWith('wallet-ui:'));return tag?tag.split(':')[1]:transaction.type==='deposit'?'income':transaction.type==='withdrawal'?'expense':'transfer'}
  function fillTransactionForm(transaction,editing=false){fillTransactionFormBase(transaction,editing);if(['expense','income'].includes(state.type)){state.pendingProperty=propertyOf(transaction);ensureProperties().then(renderPropertyOptions)}}
  function fillTransactionFormBase(transaction,editing=false){state.prefillAccountId=null;state.editingTransactionId=editing?transaction.id:null;state.editingJournalId=editing?transaction.journalId:null;state.editingTransactionTags=editing?(transaction.tags||[]):[];selectType(transactionUiType(transaction));setAmountInput(transaction.amount);$('#txnNote').value=transaction.description||'';$('#txnDate').value=formatVietnamDateTime(transaction.date);if(transaction.category){if(!$(`#txnCategory option[value="${transaction.category}"]`))$('#txnCategory').add(new Option(transaction.category,transaction.category));$('#txnCategory').value=transaction.category;renderSubcategories(transaction.subcategory||'')}if(transaction.sourceId){ensureAccountOption($('#txnSourceAccount'),transaction.sourceId,transaction.sourceName);$('#txnSourceAccount').value=String(transaction.sourceId)}if(transaction.destinationId){ensureAccountOption($('#txnDestinationAccount'),transaction.destinationId,transaction.destinationName);$('#txnDestinationAccount').value=String(transaction.destinationId)}const tags=userTags(transaction.tags);$('#txnTags').value=tags.join(', ');syncBigFlag();state.editingMarkers=editing?(String(transaction.notes||'').match(/\[FINWEALTH_TRADE\]\{[^\n]*\}/)||[''])[0]:'';$('#txnNotes').value=String(transaction.notes||'').replace(/\[FINWEALTH_(?:TRADE|INVEST)\]\{[^\n]*\}/g,'').trim();const budgetSelect=$('#txnBudget'),billSelect=$('#txnBill');if(transaction.budgetId){if(![...budgetSelect.options].some(option=>option.value===String(transaction.budgetId)))budgetSelect.add(new Option(transaction.budgetName||'Ngân sách',String(transaction.budgetId)));budgetSelect.value=String(transaction.budgetId)}else budgetSelect.value='';if(transaction.billId){if(![...billSelect.options].some(option=>option.value===String(transaction.billId)))billSelect.add(new Option(transaction.billName||'Hóa đơn',String(transaction.billId)));billSelect.value=String(transaction.billId)}else billSelect.value='';setAdvancedOpen(Boolean(tags.length||$('#txnNotes').value||transaction.budgetId||transaction.billId));$('#saveTxn').lastChild.textContent=editing?' Cập nhật':' Lưu';$('#addTxnModal').classList.add('open')}
  // Bất động sản liên quan của một khoản thu/chi (thẻ finwealth-property:<id tài khoản bất động sản>).
  function propertyOf(transaction){const tag=(transaction.tags||[]).find(item=>String(item).startsWith('finwealth-property:'));return tag?String(tag).slice('finwealth-property:'.length):''}
  async function ensureProperties(){if(state.properties&&Date.now()-state.propertiesAt<60000)return;try{state.properties=(await api('/properties')).data}catch{state.properties=[]}state.propertiesAt=Date.now()}
  function syncPropertyRow(){const row=$('#txnPropertyRow');if(row)row.hidden=!['expense','income'].includes(state.type)||!(state.properties||[]).length}
  function renderPropertyOptions(){const select=$('#txnProperty');if(!select)return;const list=state.properties||[],labels=new Set(list.map(item=>item.profileLabel)),keep=select.value||state.pendingProperty||'';select.innerHTML='<option value="">Không gắn</option>'+list.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}${labels.size>1?` (${esc(item.profileLabel)})`:''}</option>`).join('');select.value=list.some(item=>String(item.id)===String(keep))?String(keep):'';state.pendingProperty='';syncPropertyRow()}
  function resetTransactionEdit(){state.pendingProperty='';setTimeout(syncBigFlag,0);if($('#txnProperty'))$('#txnProperty').value='';state.editingTransactionId=null;state.editingJournalId=null;state.editingTransactionTags=[];$('#saveTxn').lastChild.textContent=' Lưu';if($('#txnSubcategory'))$('#txnSubcategory').value='';$('#txnTags').value='';$('#txnNotes').value='';$('#txnBudget').value='';$('#txnBill').value='';state.editingMarkers='';setAdvancedOpen(false)}
  const AMOUNT_ALLOWED=/[^0-9+\-*/().,\s]/g;
  function evaluateAmountExpression(raw){
    const text=String(raw??'').replace(/,/g,'').replace(/[x×X]/g,'*').replace(/[÷:]/g,'/').replace(/\s+/g,'');
    if(!text)return null;
    if(!/^[0-9+\-*/().]+$/.test(text))return NaN;
    let i=0;
    const peek=()=>text[i];
    const parseAtom=()=>{
      if(peek()==='('){i++;const value=parseExpression();if(peek()!==')')throw new Error('unbalanced');i++;return value}
      const start=i;while(i<text.length&&/[0-9.]/.test(text[i]))i++;
      const number=Number(text.slice(start,i));
      if(i===start||!Number.isFinite(number))throw new Error('number');
      return number;
    };
    const parseUnary=()=>{const op=peek();if(op==='+'||op==='-'){i++;const value=parseUnary();return op==='-'?-value:value}return parseAtom()};
    const parseTerm=()=>{let value=parseUnary();for(;;){const op=peek();if(op!=='*'&&op!=='/')return value;i++;const rhs=parseUnary();value=op==='*'?value*rhs:value/rhs}};
    const parseExpression=()=>{let value=parseTerm();for(;;){const op=peek();if(op!=='+'&&op!=='-')return value;i++;const rhs=parseTerm();value=op==='+'?value+rhs:value-rhs}};
    try{const value=parseExpression();return i===text.length&&Number.isFinite(value)?value:NaN}catch{return NaN}
  }
  const AMOUNT_MAX_DIGITS=12;
  const capAmountDigits=text=>String(text??'').replace(/\d+/g,run=>run.slice(0,AMOUNT_MAX_DIGITS));
  const groupAmountDigits=text=>String(text??'').replace(/,/g,'').replace(/\d+(\.\d*)?/g,match=>{const [whole,decimals]=match.split('.'),grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,',');return decimals===undefined?grouped:`${grouped}.${decimals}`});
  const formatAmountValue=value=>groupAmountDigits(String(Math.round(Number(value)*100)/100));
  const isAmountExpression=text=>/[+\-*/()x×X÷:]/.test(String(text??'').trim().replace(/^-/,''));
  function formatAmountInput(input){
    const before=input.value,caret=input.selectionStart??before.length,typedBefore=before.slice(0,caret).replace(/[,\s]/g,'').length;
    const formatted=groupAmountDigits(capAmountDigits(before.replace(/[x×X]/g,'*').replace(/[÷:]/g,'/').replace(AMOUNT_ALLOWED,'').replace(/[\s,]/g,'')));
    if(formatted===before)return;
    let position=0,seen=0;
    while(position<formatted.length&&seen<typedBefore){if(formatted[position]!==',')seen++;position++}
    input.value=formatted;
    if(document.activeElement===input)input.setSelectionRange(position,position);
  }
  function renderAmountHint(){
    const input=$('#txnAmount'),hint=$('#txnAmountHint');
    if(!input||!hint)return;
    const raw=input.value.trim();
    hint.classList.remove('is-result','is-error');
    if(!raw||!isAmountExpression(raw)){hint.hidden=true;hint.textContent='';return}
    const value=evaluateAmountExpression(raw);
    hint.hidden=false;
    if(value===null||Number.isNaN(value)){hint.textContent='Phép tính chưa hợp lệ';hint.classList.add('is-error');return}
    hint.textContent=`= ${formatAmountValue(value)} đ`;hint.classList.add('is-result');
  }
  const readAmountInput=()=>{const value=evaluateAmountExpression($('#txnAmount').value);return value===null||Number.isNaN(value)?NaN:Math.round(value*100)/100};
  function setAmountInput(value){
    const input=$('#txnAmount');if(!input)return;
    const number=Number(value);
    input.value=Number.isFinite(number)&&value!==''&&value!==null?formatAmountValue(number):'';
    renderAmountHint();
  }
  function commitAmountInput(){
    const input=$('#txnAmount');if(!input)return;
    const raw=input.value.trim();
    if(!raw||!isAmountExpression(raw))return renderAmountHint();
    const value=evaluateAmountExpression(raw);
    if(value===null||Number.isNaN(value))return renderAmountHint();
    setAmountInput(value);
  }
  async function save(closeAfter=true) {
    const parsedDate=parseVietnamDateTime($('#txnDate').value);if(!parsedDate)return toast('Thời gian phải đúng định dạng dd/mm/yyyy HH:mm.',true);$('#txnDate').value=parsedDate.display;
    const c=configs[state.type], amount=readAmountInput(), sourceId=c.source==='fixed'?null:$('#txnSourceAccount').value, destinationId=c.destination==='fixed'?null:$('#txnDestinationAccount').value;
    if(!Number.isFinite(amount)||amount<=0)return toast('Vui lòng nhập số tiền hợp lệ.',true);
    if(c.source!=='fixed'&&!sourceId)return toast('Vui lòng chọn tài khoản nguồn.',true);
    if(c.destination!=='fixed'&&!destinationId)return toast('Vui lòng chọn tài khoản đích.',true);
    if(sourceId&&destinationId&&sourceId===destinationId)return toast('Tài khoản nguồn và đích phải khác nhau.',true);
    const button=$('#saveTxn');button.disabled=true;
    try { const editingId=state.editingTransactionId;await api(editingId?`/transactions/${editingId}`:'/transactions',{method:editingId?'PUT':'POST',body:JSON.stringify({uiType:state.type,amount,date:parsedDate.iso,description:$('#txnNote').value||$('#txnCategory').value||'Giao dịch Wallet UI',category:$('#txnCategoryRow').hidden?null:$('#txnCategory').value,subcategory:$('#txnCategoryRow').hidden?null:$('#txnSubcategory').value,propertyId:['expense','income'].includes(state.type)?($('#txnProperty')?.value||''):'',tags:$('#txnTags').value.split(',').map(item=>item.trim()).filter(Boolean),notes:[$('#txnNotes').value.trim(),state.editingMarkers].filter(Boolean).join('\n'),budgetId:state.type==='expense'?$('#txnBudget').value:'',billId:state.type==='expense'?$('#txnBill').value:'',sourceId,destinationId,sourceName:c.sourceName,destinationName:c.destinationName,journalId:state.editingJournalId,origin:editingId?originFromTags(state.editingTransactionTags):'manual'})}); if(closeAfter)$('#addTxnModal').classList.remove('open');setAmountInput('');$('#txnNote').value='';resetTransactionEdit();toast(editingId?'Đã cập nhật giao dịch.':'Đã lưu giao dịch vào Firefly.');invalidateLoaded();state.budgetOptions=null;await load(true);await reloadActivePanels();if(!closeAfter)$('#txnAmount').focus(); }
    catch(e){toast(e.message,true)} finally{button.disabled=false}
  }

  $$('[data-page]').forEach(n=>n.addEventListener('click',e=>{e.preventDefault();$$('.page').forEach(p=>p.classList.remove('active'));$$('[data-page]').forEach(x=>x.classList.remove('active'));$(`#page-${n.dataset.page}`)?.classList.add('active');$$(`[data-page="${n.dataset.page}"]`).forEach(x=>x.classList.add('active'));history.replaceState(null,'',`#${n.dataset.page}`);if(state.booted&&n.dataset.page!=='reports')load()}));
  $$('.w-select').forEach(wrapper=>wrapper.addEventListener('click',event=>{if(event.target.closest('select'))return;const select=wrapper.querySelector('select');if(!select||select.disabled)return;event.preventDefault();try{if(typeof select.showPicker==='function')select.showPicker();else{select.focus();select.click()}}catch{select.focus()}}));
  $('#collapseBtn').addEventListener('click',()=>$('#sidebar').classList.toggle('collapsed'));
  // Điện thoại: thanh bên là ngăn kéo mở bằng nút ☰; chọn một mục (trừ "Báo cáo", còn phải chọn loại) hoặc chạm lớp phủ thì đóng.
  const MOBILE_NAV=window.matchMedia('(max-width:860px)');
  const setNav=open=>{document.body.classList.toggle('nav-open',open);$('#navToggle').setAttribute('aria-expanded',String(open))};
  $('#navToggle').addEventListener('click',()=>setNav(!document.body.classList.contains('nav-open')));
  $('#navBackdrop').addEventListener('click',()=>setNav(false));
  document.addEventListener('keydown',event=>{if(event.key==='Escape')setNav(false)});
  $('#sidebar').addEventListener('click',event=>{if(MOBILE_NAV.matches&&event.target.closest('.menu-item:not(#nav-reports),.report-subitem,.add-note-btn'))setNav(false)});
  const syncMobileNav=()=>{if(MOBILE_NAV.matches)$('#sidebar').classList.remove('collapsed');else setNav(false)};
  MOBILE_NAV.addEventListener('change',syncMobileNav);syncMobileNav();
  $('#mobileAdd').addEventListener('click',()=>$('#addNoteBtn').click());
  // Chọn loại báo cáo ngay trong trang (trên điện thoại thanh bên bị ẩn); giữ đồng bộ với mục đang chọn ở thanh bên.
  const reportSelect=$('#reportViewSelect');
  reportSelect.innerHTML=$$('.report-subitem').map(item=>`<option value="${item.dataset.reportView}">${esc(item.querySelector('span')?.textContent||item.dataset.reportView)}</option>`).join('');
  reportSelect.addEventListener('change',()=>{state.reportView=reportSelect.value;$('#nav-reports').click()});
  const syncReportSelect=()=>{const active=$('.report-subitem.active');if(active)reportSelect.value=active.dataset.reportView};
  new MutationObserver(syncReportSelect).observe($('#reportMenuGroup'),{subtree:true,attributes:true,attributeFilter:['class']});syncReportSelect();
  $('#userBtn').addEventListener('click',event=>{event.stopPropagation();$('#profileMenu').classList.toggle('open')});
  $('#profileMenu').addEventListener('click',event=>event.stopPropagation());
  const openProfileModal=profile=>{state.editingProfileId=profile?.id||null;$('#profileModalTitle').textContent=profile?'Chỉnh sửa kết nối Firefly':'Thêm kết nối Firefly';$('#profileName').value=profile?.name||'';$('#profileContributor').value=profile?.contributor||'';$('#profileCommon').checked=Boolean(profile?.common);$('#profileToken').value='';$('#profileToken').placeholder=profile?'Để trống nếu không thay đổi token':'Dán token mới từ Firefly';$('#profileTokenHint').textContent=profile?'Token hiện tại được bảo mật và không hiển thị. Chỉ nhập khi muốn thay token mới.':'Tạo token trong Firefly của người dùng cần kết nối.';$('#saveProfileIcon').setAttribute('data-lucide',profile?'save':'link');$('#saveProfileLabel').textContent=profile?'Lưu thay đổi':'Kết nối';$('#profileMenu').classList.remove('open');$('#addProfileModal').classList.add('open');lucide.createIcons();$('#profileName').focus()};
  $('#profileList').addEventListener('click',event=>{const edit=event.target.closest('[data-edit-profile]');if(edit){const profile=state.profiles.find(item=>item.id===edit.dataset.editProfile);if(profile)openProfileModal(profile);return}const button=event.target.closest('[data-select-profile]');if(button)switchProfile(button.dataset.selectProfile)});
  const closeProfileModal=()=>{state.editingProfileId=null;$('#addProfileModal').classList.remove('open');$('#profileName').value='';$('#profileToken').value=''};
  async function logout(everywhere){if(everywhere&&!confirm('Đăng xuất Finwealth trên mọi thiết bị đang đăng nhập bằng tài khoản này?'))return;try{await api(everywhere?'/auth/logout-all':'/auth/logout',{method:'POST',body:'{}'});location.reload()}catch(error){toast(error.message,true)}}
  $('#logoutBtn').addEventListener('click',()=>logout(false));$('#logoutAllBtn').addEventListener('click',()=>logout(true));
  $('#openAddProfile').addEventListener('click',()=>openProfileModal(null));$('#closeAddProfile').addEventListener('click',closeProfileModal);$('#cancelAddProfile').addEventListener('click',closeProfileModal);
  $('#saveProfile').addEventListener('click',async()=>{const name=$('#profileName').value.trim(),token=$('#profileToken').value.trim(),button=$('#saveProfile'),editingId=state.editingProfileId;if(!name||(!editingId&&token.length<100)||(editingId&&token&&token.length<100))return toast(editingId?'Vui lòng nhập tên và token hợp lệ nếu muốn thay token.':'Vui lòng nhập tên hồ sơ và token Firefly hợp lệ.',true);button.disabled=true;try{await api(editingId?`/profiles/${encodeURIComponent(editingId)}`:'/profiles',{method:editingId?'PUT':'POST',body:JSON.stringify({name,token,contributor:$('#profileContributor').value.trim(),common:$('#profileCommon').checked})});$('#profileToken').value='';location.reload()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  let amountComposing=false;
  $('#txnAmount').addEventListener('compositionstart',()=>{amountComposing=true});
  $('#txnAmount').addEventListener('compositionend',event=>{amountComposing=false;formatAmountInput(event.target);renderAmountHint()});
  $('#txnAmount').addEventListener('input',event=>{if(amountComposing||event.isComposing)return;formatAmountInput(event.target);renderAmountHint()});
  $('#txnAmount').addEventListener('blur',commitAmountInput);
  $('#txnAmount').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();commitAmountInput()}});
  $('#addNoteBtn').addEventListener('click',()=>{state.prefillAccountId=null;resetTransactionEdit();selectType('expense');$('#addTxnModal').classList.add('open');$('#txnAmount').focus();ensureCategories()});
  $$('.m-tab').forEach(t=>t.addEventListener('click',()=>{selectType(t.dataset.mtype);if(t.dataset.mtype==='expense'||t.dataset.mtype==='income')ensureCategories()}));
  $('#openAddTxnModal').addEventListener('click',()=>{state.prefillAccountId=null;resetTransactionEdit();selectType('expense');$('#addTxnModal').classList.add('open');ensureCategories()});
  $('#closeAddTxnModal').addEventListener('click',()=>{resetTransactionEdit();$('#addTxnModal').classList.remove('open')}); $('#cancelAddTxn').addEventListener('click',()=>{resetTransactionEdit();$('#addTxnModal').classList.remove('open')}); $('#saveTxn').addEventListener('click',()=>save(true));$('#saveAndAddTxn').addEventListener('click',()=>save(false));
  const updateSavingMaturity=()=>{const start=$('#savingStartDate').value,months=Number($('#savingTerm').value);if(!start)return $('#savingMaturityDate').value='';const date=new Date(`${start}T00:00:00Z`);date.setUTCMonth(date.getUTCMonth()+months);$('#savingMaturityDate').value=date.toISOString().slice(0,10)};
  const updateSavingSourceHint=()=>{const source=state.assets.find(a=>a.id===$('#savingSource').value),amount=Number($('#savingAmount').value)||0;$('#savingSourceHint').textContent=source?`Tạo giao dịch chuyển ${money(amount)} từ ${source.name} sang sổ vào ngày gửi.${amount>Number(source.balance)?` Lưu ý: số dư ví hiện chỉ còn ${money(source.balance)}.`:''}`:'Ghi số tiền gốc làm số dư đầu kỳ của sổ, không trừ ví nào. Chỉ dùng khi tiền đã được trừ khỏi ví ở giao dịch khác.'};
  const matchSavingSource=()=>{const bank=$('#savingBank').value.trim().toLowerCase(),name=a=>a.name.trim().toLowerCase(),accounts=state.assets.filter(a=>a.active&&!['savingAsset','ccAsset'].includes(a.typeLabel)),match=bank&&(accounts.find(a=>name(a)===bank)||accounts.find(a=>bank.startsWith(name(a))||name(a).startsWith(bank)));if(match)$('#savingSource').value=match.id;updateSavingSourceHint()};
  const fillSavingSource=()=>{$('#savingSource').innerHTML=state.assets.filter(a=>a.active&&a.typeLabel!=='savingAsset'&&a.group!=='provision').map(a=>`<option value="${a.id}">${esc(a.name)} — ${money(a.balance)}</option>`).join('')+'<option value="">Không trừ ví nào (sổ đã mở từ trước)</option>';$('#savingSource').dataset.touched='';matchSavingSource()};
  const openSavingModal=saving=>{const meta=saving?.savingMeta||{},today=isoDate();state.editingSavingId=saving?.id||null;$('#savingModalTitle').textContent=saving?'Chỉnh sửa sổ tiết kiệm':'Thêm sổ tiết kiệm';$('#savingName').value=saving?.name||'';if(meta.bank&&![...$('#savingBank').options].some(o=>o.value===meta.bank))$('#savingBank').add(new Option(meta.bank,meta.bank));$('#savingBank').value=meta.bank||'';$('#savingAmount').value=saving?.balance||'';$('#savingAmount').disabled=Boolean(saving);$('#savingAmountLabel').textContent=saving?'Số dư hiện tại (không chỉnh sửa)':'Số tiền gốc';$('#savingInterest').value=saving?.interest||'';$('#savingTerm').value=String(meta.termMonths||6);$('#savingStartDate').value=meta.startDate||today;if(meta.maturityDate)$('#savingMaturityDate').value=meta.maturityDate;else updateSavingMaturity();$('#saveSaving').lastChild.textContent=saving?' Cập nhật':' Lưu';$('#savingSourceRow').hidden=Boolean(saving);$('#deleteSaving').hidden=!saving;if(!saving)fillSavingSource();$('#addSavingModal').classList.add('open')};
  const closeSavingModal=()=>{state.editingSavingId=null;$('#addSavingModal').classList.remove('open')};
  $('#openAddSavingModal').addEventListener('click',()=>openSavingModal(null));$('#closeAddSavingModal').addEventListener('click',closeSavingModal);$('#cancelAddSaving').addEventListener('click',closeSavingModal);$('#savingStartDate').addEventListener('change',updateSavingMaturity);$('#savingTerm').addEventListener('change',updateSavingMaturity);$('#savingBank').addEventListener('change',()=>{if(!$('#savingSource').dataset.touched)matchSavingSource()});$('#savingSource').addEventListener('change',()=>{$('#savingSource').dataset.touched='1';updateSavingSourceHint()});$('#savingAmount').addEventListener('input',updateSavingSourceHint);$('#savingsList').addEventListener('click',event=>{const edit=event.target.closest('[data-edit-saving]'),settle=event.target.closest('[data-settle-saving]'),saving=state.savings.find(item=>item.id===(edit?.dataset.editSaving||settle?.dataset.settleSaving));if(!saving)return;if(edit)openSavingModal(saving);else openSettleModal(saving)});
  $('#deleteSaving').addEventListener('click',async()=>{const button=$('#deleteSaving'),saving=state.savings.find(item=>item.id===state.editingSavingId);if(!saving||!confirm(`Xóa vĩnh viễn sổ “${saving.name}”? Mọi giao dịch gắn với sổ (số dư đầu kỳ, chuyển tiền vào/ra sổ) cũng bị xóa theo, số dư các ví liên quan được hoàn lại. Thao tác này không thể hoàn tác.`))return;button.disabled=true;try{await api(`/accounts/${saving.id}`,{method:'DELETE'});closeSavingModal();toast(`Đã xóa sổ ${saving.name}.`);invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#savingViewTabs').addEventListener('click',event=>{const tab=event.target.closest('[data-saving-view]');if(!tab||tab.dataset.savingView===state.savingView)return;state.savingView=tab.dataset.savingView;renderSavings();lucide.createIcons()});
  const settlingSaving=()=>state.savings.find(item=>item.id===state.settlingSavingId);
  const updateSettlement=(recalculate=true)=>{const saving=settlingSaving();if(!saving)return;const result=savingSettlement(saving,$('#settleDate').value,Number($('#settleDemandRate').value)||0);state.settleCalc=result;if(recalculate)$('#settleInterest').value=['manual','invalid'].includes(result.mode)?'':String(result.interest);$('#settleCalc').className=`settle-calc ${result.mode}`;$('#settleCalc').innerHTML=`<span class="settle-mode">${esc(result.label)}</span><p>${esc(result.detail)}</p>${result.warning?`<p class="settle-warning">${esc(result.warning)}</p>`:''}`;$('#settleTotal').textContent=money(Math.max(0,Number(saving.balance)||0)+Math.max(0,Number($('#settleInterest').value)||0))};
  const openSettleModal=saving=>{const meta=saving.savingMeta||{},bank=String(meta.bank||'').trim().toLowerCase(),accounts=state.assets.filter(a=>a.active&&a.id!==saving.id&&a.group!=='provision').sort((a,b)=>(a.typeLabel==='savingAsset')-(b.typeLabel==='savingAsset')),preferred=accounts.find(a=>a.typeLabel!=='savingAsset'&&a.name.toLowerCase()===bank)||accounts.find(a=>a.typeLabel!=='savingAsset'&&bank&&a.name.toLowerCase().startsWith(bank))||accounts[0];if(!preferred)return toast('Chưa có tài khoản đang hoạt động để nhận tiền tất toán.',true);state.settlingSavingId=saving.id;$('#settleSummary').innerHTML=`<div><p class="sav-name">${esc(saving.name)}</p><p class="sav-bank">${esc(meta.bank||'Tài khoản tiết kiệm Firefly')}</p></div><dl><div><dt>Tiền gốc</dt><dd>${money(saving.balance)}</dd></div><div><dt>Lãi suất</dt><dd>${saving.interest?`${rateText(saving.interest)}% / năm`:'—'}</dd></div><div><dt>Ngày gửi</dt><dd>${savingDate(meta.startDate)}</dd></div><div><dt>Ngày đáo hạn</dt><dd>${savingDate(meta.maturityDate)}</dd></div></dl>`;$('#settleDestination').innerHTML=accounts.map(a=>`<option value="${a.id}">${esc(a.name)}${a.typeLabel==='savingAsset'?' (sổ tiết kiệm)':''}</option>`).join('');$('#settleDestination').value=preferred.id;$('#settleDate').value=isoDate();updateSettlement();$('#settleSavingModal').classList.add('open')};
  const closeSettleModal=()=>{state.settlingSavingId=null;state.settleCalc=null;$('#settleSavingModal').classList.remove('open')};
  $('#closeSettleSavingModal').addEventListener('click',closeSettleModal);$('#cancelSettleSaving').addEventListener('click',closeSettleModal);$('#settleDate').addEventListener('change',()=>updateSettlement());$('#settleDemandRate').addEventListener('input',()=>updateSettlement());$('#settleInterest').addEventListener('input',()=>updateSettlement(false));
  $('#confirmSettleSaving').addEventListener('click',async()=>{const button=$('#confirmSettleSaving'),saving=settlingSaving(),calc=state.settleCalc,date=$('#settleDate').value,interest=Number($('#settleInterest').value||0);if(!saving||!calc)return;if(!date||calc.mode==='invalid')return toast(calc.mode==='invalid'?calc.detail:'Vui lòng chọn ngày tất toán.',true);if(!Number.isFinite(interest)||interest<0)return toast('Tiền lãi không hợp lệ.',true);const note=calc.mode==='manual'?'Tiền lãi nhập tay khi tất toán.':`${calc.label}: ${calc.detail}${Math.round(interest)!==calc.interest?` Số tự tính ${money(calc.interest)}, lãi thực nhận nhập tay.`:''}`;button.disabled=true;try{const result=await api(`/accounts/${saving.id}/settle`,{method:'POST',body:JSON.stringify({date,destinationId:$('#settleDestination').value,interest,mode:calc.mode,note})});closeSettleModal();toast(`Đã tất toán ${saving.name}: nhận ${money(result.data.total)} về ${result.data.destination}.`);invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#saveSaving').addEventListener('click',async()=>{const button=$('#saveSaving'),editingId=state.editingSavingId,source=editingId?null:state.assets.find(a=>a.id===$('#savingSource').value),payload={name:$('#savingName').value,bank:$('#savingBank').value,amount:Number($('#savingAmount').value),interest:Number($('#savingInterest').value),termMonths:Number($('#savingTerm').value),startDate:$('#savingStartDate').value,maturityDate:$('#savingMaturityDate').value};if(!payload.name.trim()||!payload.bank||(!editingId&&(payload.amount<0||!Number.isFinite(payload.amount)))||payload.interest<0||!Number.isFinite(payload.interest))return toast('Vui lòng nhập đầy đủ thông tin sổ tiết kiệm.',true);button.disabled=true;try{if(editingId)await api(`/accounts/${editingId}`,{method:'PUT',body:JSON.stringify({...payload,saving:true})});else await api('/accounts',{method:'POST',body:JSON.stringify({...payload,sourceId:source?.id||''})});closeSavingModal();$('#savingName').value='';$('#savingAmount').value='';$('#savingInterest').value='';toast(editingId?'Đã cập nhật sổ tiết kiệm.':source?`Đã tạo sổ tiết kiệm và trừ ${money(payload.amount)} từ ${source.name}.`:'Đã tạo sổ tiết kiệm trong Firefly.');invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#txnCategoryChips').addEventListener('click',event=>{const button=event.target.closest('[data-category]');if(!button)return;$('#txnCategory').value=button.dataset.category;renderSubcategories();$$('[data-category]',$('#txnCategoryChips')).forEach(item=>item.classList.toggle('active',item===button))});
  $('#txnCategory').addEventListener('change',()=>{renderSubcategories();$$('[data-category]',$('#txnCategoryChips')).forEach(item=>item.classList.toggle('active',item.dataset.category===$('#txnCategory').value))});
  // Góp vốn vào tài sản chung: một lần nhập, server ghi hai bút toán Góp vốn ở hai hồ sơ.
  const closeCapital=()=>$('#capitalModal').classList.remove('open');
  const capitalAccountLabel=item=>`${item.name} (${money(item.balance)})`;
  function fillCapitalTargetAccounts(){const profile=state.capital.targets.find(item=>item.profileId===$('#capitalToProfile').value),accounts=profile?.accounts||[];$('#capitalToAccount').innerHTML=accounts.length?accounts.map(item=>`<option value="${esc(item.id)}">${esc(capitalAccountLabel(item))}</option>`).join(''):'<option value="">Hồ sơ này chưa có tài sản/quỹ nhận được</option>';updateCapitalHint()}
  function updateCapitalHint(){const profile=state.capital.targets.find(item=>item.profileId===$('#capitalToProfile').value),amount=Number($('#capitalAmount').value);$('#capitalHint').textContent=`Ứng dụng tự ghi hai bút toán "Góp vốn": chi${amount>0?` ${money(amount)}`:''} ở hồ sơ ${state.capital.profileName} và thu${amount>0?` ${money(amount)}`:''} ở hồ sơ ${profile?.profileName||'nhận'}. Hai khoản này không tính vào thu chi, chỉ chuyển tài sản.`}
  async function openCapitalModal(){
    try{state.capital=(await api('/capital/options')).data}catch(error){return toast(error.message,true)}
    const data=state.capital;
    if(data.message)return toast(data.message,true);
    if(!data.from.length||!data.targets.length)return toast(data.targets.length?'Hồ sơ này chưa có tài khoản nào để góp từ.':'Chưa có hồ sơ chung của gia đình để nhận góp vốn.',true);
    $('#capitalIntro').textContent=`Người góp: ${data.contributor} (hồ sơ ${data.profileName}).`;
    $('#capitalFrom').innerHTML=data.from.map(item=>`<option value="${esc(item.id)}">${esc(capitalAccountLabel(item))}</option>`).join('');
    const defaultTarget=data.targets.find(item=>item.common)||data.targets[0];
    $('#capitalToProfile').innerHTML=data.targets.map(item=>`<option value="${esc(item.profileId)}">${esc(item.profileName)}</option>`).join('');$('#capitalToProfile').value=defaultTarget.profileId;$('#capitalToProfile').disabled=data.targets.length===1;
    fillCapitalTargetAccounts();$('#capitalAmount').value='';$('#capitalDate').value=isoDate();$('#capitalNote').value='';updateCapitalHint();
    $('#capitalModal').classList.add('open');
  }
  // Chuyển nội bộ giữa Boss và Quỹ đen: cũng một lần nhập, server ghi hai bút toán "Chuyển nội bộ" (không tính thu chi) ở hai hồ sơ.
  const closeFund=()=>$('#fundModal').classList.remove('open');
  function fillFundTargetAccounts(){const profile=state.fund.targets.find(item=>item.profileId===$('#fundToProfile').value),accounts=profile?.accounts||[];$('#fundToAccount').innerHTML=accounts.length?accounts.map(item=>`<option value="${esc(item.id)}">${esc(capitalAccountLabel(item))}</option>`).join(''):'<option value="">Hồ sơ này chưa có tài khoản nhận được</option>';updateFundHint()}
  function updateFundHint(){const profile=state.fund.targets.find(item=>item.profileId===$('#fundToProfile').value),amount=Number($('#fundAmount').value);$('#fundHint').textContent=`Ứng dụng tự ghi hai bút toán "Chuyển nội bộ": chi${amount>0?` ${money(amount)}`:''} ở hồ sơ ${state.fund.profileName} và thu${amount>0?` ${money(amount)}`:''} ở hồ sơ ${profile?.profileName||'nhận'}. Hai khoản này không tính vào thu chi, chỉ chuyển tiền giữa hai hồ sơ.`}
  async function openFundModal(){
    try{state.fund=(await api('/fund/options')).data}catch(error){return toast(error.message,true)}
    const data=state.fund;
    if(data.message)return toast(data.message,true);
    if(!data.from.length||!data.targets.length)return toast('Hồ sơ này chưa có tài khoản nào để chuyển.',true);
    $('#fundIntro').textContent=data.fundSide?`Chuyển từ hồ sơ ${data.profileName} về hồ sơ cá nhân.`:`Chuyển từ hồ sơ ${data.profileName} sang quỹ đen. Phía Boss chỉ ghi "Chuyển khoản nội bộ", phần ghi chú chỉ nằm ở quỹ đen.`;
    $('#fundFrom').innerHTML=data.from.map(item=>`<option value="${esc(item.id)}">${esc(capitalAccountLabel(item))}</option>`).join('');
    $('#fundToProfile').innerHTML=data.targets.map(item=>`<option value="${esc(item.profileId)}">${esc(item.profileName)}</option>`).join('');$('#fundToProfile').disabled=data.targets.length===1;
    fillFundTargetAccounts();$('#fundAmount').value='';$('#fundDate').value=isoDate();$('#fundNote').value='';updateFundHint();
    $('#fundModal').classList.add('open');
  }
  // ---- Cân bằng: chuyển nội bộ từ tiểu khoản quỹ đen về tài khoản Boss đang âm, về mức đệm hợp lí thay vì 0.
  // Cùng công thức với server (balanceAmount): toParent = Quỹ đen → tài khoản cha đang âm; toSub = tài khoản cha → tiểu khoản Quỹ đen đang âm. Bên cho không bị kéo xuống âm.
  const balanceAmount=(item,target)=>item.direction==='toParent'?Math.max(0,Math.min(Math.floor(item.subBalance),Math.floor(target-item.parentBalance))):item.direction==='toSub'?Math.max(0,Math.min(Math.floor(item.parentBalance),Math.ceil(target-item.subBalance))):0;
  const balanceSkipText=(item,owner)=>item.parentBalance>=0&&item.subBalance>=0?'Cả hai bên đều không âm nên không cần cân bằng.':item.parentBalance<0&&item.subBalance<0?'Cả hai bên đều âm, không có số dư dương để chuyển.':item.parentBalance<0?'Quỹ đen không có số dư dương để chuyển.':`${esc(owner)} không có số dư dương để chuyển.`;
  const closeBalance=()=>$('#balanceModal').classList.remove('open');
  function balanceTarget(item){const input=$(`[data-balance-target="${item.subId}"]`);return input?Number(input.value):NaN}
  function updateBalanceResults(){
    const plan=state.balancePlan;let total=0,count=0;
    for(const item of plan.items){
      const box=$(`[data-balance-result="${item.subId}"]`);if(!box)continue;
      const target=balanceTarget(item),amount=Number.isFinite(target)&&target>=0?balanceAmount(item,target):0;
      if(amount>0){total+=amount;count++}
      const toSub=item.direction==='toSub',short=amount>0&&(toSub?item.subBalance+amount<target:item.parentBalance+amount<target);
      box.className=`balance-result${amount>0?' ok':''}`;
      box.innerHTML=amount<=0?'Mức mong muốn không cao hơn số dư hiện tại nên không chuyển.':toSub
        ?`Chuyển <b>${money(amount)}</b> từ ${esc(item.parentName)} sang ${esc(item.subName)}: ${esc(plan.ownerName)} còn <b>${money(item.parentBalance-amount)}</b>, Quỹ đen còn <b>${money(item.subBalance+amount)}</b>.${short?` ${esc(plan.ownerName)} chỉ có ${money(item.parentBalance)} nên ${esc(item.subName)} vẫn thấp hơn mức mong muốn.`:''}`
        :`Chuyển <b>${money(amount)}</b> từ ${esc(item.subName)} về ${esc(item.parentName)}: ${esc(plan.ownerName)} còn <b>${money(item.parentBalance+amount)}</b>, Quỹ đen còn <b>${money(item.subBalance-amount)}</b>.${short?` Quỹ đen chỉ đủ ${money(item.subBalance)} nên ${esc(item.parentName)} vẫn thấp hơn mức mong muốn.`:''}`;
    }
    $('#balanceHint').textContent=count?`Sẽ ghi ${count} lần chuyển nội bộ, tổng ${money(total)}. Mỗi lần gồm hai bút toán ở hai hồ sơ, không tính vào thu chi; tiền thật trong ngân hàng không đổi.`:'';
    $('#saveBalance').disabled=!count;
  }
  function renderBalanceRows(){
    const plan=state.balancePlan;
    $('#balanceList').innerHTML=plan.items.map(item=>{
      const head=`<div class="balance-row"><div class="balance-title"><strong>${esc(item.parentName)}</strong> ⇄ ${esc(item.subName)}</div><div class="balance-now">${esc(plan.ownerName)} <b class="${item.parentBalance<0?'neg':''}">${money(item.parentBalance)}</b> · Quỹ đen <b class="${item.subBalance<0?'neg':''}">${money(item.subBalance)}</b></div>`;
      if(!item.direction)return `${head}<div class="balance-skip">${balanceSkipText(item,plan.ownerName)}</div></div>`;
      if(item.direction==='toSub')return `${head}<label class="balance-target">Số dư ${esc(item.subName)} mong muốn sau khi cân bằng<div class="amount-input"><input type="number" min="0" step="100000" data-balance-target="${esc(item.subId)}" value="${item.suggestedSubTarget}"><span class="currency">đ</span></div></label><small class="form-hint">${esc(item.subName)} đang âm nên chuyển từ ${esc(item.parentName)} sang để đưa về mức này (mặc định 0). Chỉ chuyển tối đa số dư đang có của ${esc(item.parentName)}.</small><div class="balance-result" data-balance-result="${esc(item.subId)}"></div></div>`;
      return `${head}<label class="balance-target">Số dư ${esc(item.parentName)} mong muốn sau khi cân bằng<div class="amount-input"><input type="number" min="0" step="100000" data-balance-target="${esc(item.subId)}" value="${item.suggestedTarget}"><span class="currency">đ</span></div></label><small class="form-hint">Gợi ý ${money(item.suggestedTarget)}, khoảng nửa tháng chi của ${esc(item.parentName)}: ${plan.months} tháng gần nhất bình quân ${money(item.monthlyOutflow)}/tháng (chi trực tiếp và trả thẻ tín dụng), làm tròn lên 1 triệu. Đủ dùng mà không phải về 0 và Quỹ đen vẫn giữ phần còn lại.</small><div class="balance-result" data-balance-result="${esc(item.subId)}"></div></div>`;
    }).join('')||'<div class="api-empty">Chưa có tiểu khoản nào. Thêm tiểu khoản ở trang Tài khoản trước.</div>';
    updateBalanceResults();
  }
  async function openBalanceModal(){
    try{state.balancePlan=(await api('/fund/balance-plan')).data}catch(error){return toast(error.message,true)}
    const plan=state.balancePlan;
    if(!plan.enabled)return toast('Chỉ hồ sơ quỹ mới cân bằng được.',true);
    $('#balanceIntro').textContent=`Cân bằng hai chiều cho từng tiểu khoản: bên ${plan.ownerName} âm mà Quỹ đen dương thì chuyển từ Quỹ đen về để ${plan.ownerName} có số dư đệm; Quỹ đen âm mà ${plan.ownerName} dương thì chuyển từ ${plan.ownerName} sang để Quỹ đen không âm. Bạn chỉnh mức mong muốn rồi bấm Cân bằng.`;
    renderBalanceRows();$('#balanceModal').classList.add('open');
  }
  $('#openBalance').addEventListener('click',openBalanceModal);$('#closeBalance').addEventListener('click',closeBalance);$('#cancelBalance').addEventListener('click',closeBalance);
  $('#balanceList').addEventListener('input',event=>{if(event.target.matches('[data-balance-target]'))updateBalanceResults()});
  $('#saveBalance').addEventListener('click',async()=>{
    const items=state.balancePlan.items.map(item=>({subId:item.subId,target:balanceTarget(item)})).filter(entry=>Number.isFinite(entry.target)),button=$('#saveBalance');
    if(!items.length)return;
    button.disabled=true;
    try{const result=(await api('/fund/balance',{method:'POST',body:JSON.stringify({items})})).data,done=result.results.filter(item=>item.amount>0);closeBalance();toast(done.length?`Đã cân bằng ${done.length} tiểu khoản, tổng ${money(result.total)}.`:'Không có khoản nào cần chuyển.');invalidateLoaded();await load(true);await reloadActivePanels()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  });
  // ---- Thêm tiểu khoản (chỉ hồ sơ quỹ): tạo tài khoản mới có dấu liên kết tới tài khoản cha bên hồ sơ chủ quỹ.
  const closeSubaccount=()=>$('#subaccountModal').classList.remove('open');
  const suggestSubaccountName=()=>{const options=state.subaccount,parent=options?.parents.find(item=>String(item.id)===$('#subaccountParent').value);$('#subaccountName').value=parent?`${parent.name}_${options.suffix}`:''};
  async function openSubaccountModal(){
    try{state.subaccount=(await api('/subaccount/options')).data}catch(error){return toast(error.message,true)}
    const data=state.subaccount;
    if(!data.enabled)return toast('Chỉ hồ sơ quỹ mới thêm được tiểu khoản.',true);
    if(!data.parents.length)return toast(`Hồ sơ ${data.ownerName} chưa có tài khoản nào để làm tài khoản cha.`,true);
    $('#subaccountIntro').textContent=`Tạo tài khoản trong hồ sơ này là một phần của tài khoản bên hồ sơ ${data.ownerName}, ví dụ VIB_quỹ đen là phần của VIB.`;
    $('#subaccountParent').innerHTML=data.parents.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');
    suggestSubaccountName();$('#subaccountModal').classList.add('open');
  }
  $('#openSubaccount').addEventListener('click',openSubaccountModal);$('#closeSubaccount').addEventListener('click',closeSubaccount);$('#cancelSubaccount').addEventListener('click',closeSubaccount);$('#subaccountParent').addEventListener('change',suggestSubaccountName);
  $('#saveSubaccount').addEventListener('click',async()=>{
    const button=$('#saveSubaccount'),parentId=$('#subaccountParent').value,name=$('#subaccountName').value.trim();
    if(!parentId||!name)return toast('Chọn tài khoản cha và nhập tên tiểu khoản.',true);
    button.disabled=true;
    try{await api('/subaccounts',{method:'POST',body:JSON.stringify({parentId,name})});closeSubaccount();toast('Đã tạo tiểu khoản.');invalidateLoaded();await load(true);await reloadActivePanels()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  });
  $('#openFund').addEventListener('click',openFundModal);$('#closeFund').addEventListener('click',closeFund);$('#cancelFund').addEventListener('click',closeFund);
  $('#fundToProfile').addEventListener('change',fillFundTargetAccounts);$('#fundAmount').addEventListener('input',updateFundHint);
  $('#saveFund').addEventListener('click',async()=>{
    const button=$('#saveFund'),payload={fromAccountId:$('#fundFrom').value,toProfileId:$('#fundToProfile').value,toAccountId:$('#fundToAccount').value,amount:Number($('#fundAmount').value),date:$('#fundDate').value,description:$('#fundNote').value};
    if(!payload.fromAccountId||!payload.toProfileId||!payload.toAccountId||!(payload.amount>0)||!payload.date)return toast('Chọn tài khoản chuyển, nơi nhận và nhập số tiền.',true);
    button.disabled=true;
    try{const result=(await api('/fund',{method:'POST',body:JSON.stringify(payload)})).data;closeFund();toast(`Đã chuyển ${money(result.amount)}: ${result.from.account} (${result.from.profile}) → ${result.to.account} (${result.to.profile}). Đã ghi hai bút toán Chuyển nội bộ.`);invalidateLoaded();await load(true);await reloadActivePanels()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  });
  $('#txnMemberFilter').addEventListener('change',()=>{state.txnPage=1;renderTransactions()});
  $('#openCapital').addEventListener('click',openCapitalModal);$('#closeCapital').addEventListener('click',closeCapital);$('#cancelCapital').addEventListener('click',closeCapital);
  $('#capitalToProfile').addEventListener('change',fillCapitalTargetAccounts);$('#capitalAmount').addEventListener('input',updateCapitalHint);
  $('#saveCapital').addEventListener('click',async()=>{
    const button=$('#saveCapital'),payload={fromAccountId:$('#capitalFrom').value,toProfileId:$('#capitalToProfile').value,toAccountId:$('#capitalToAccount').value,amount:Number($('#capitalAmount').value),date:$('#capitalDate').value,description:$('#capitalNote').value};
    if(!payload.fromAccountId||!payload.toProfileId||!payload.toAccountId||!(payload.amount>0)||!payload.date)return toast('Chọn tài khoản góp, nơi nhận và nhập số tiền.',true);
    button.disabled=true;
    try{const result=(await api('/capital',{method:'POST',body:JSON.stringify(payload)})).data;closeCapital();toast(`Đã góp ${money(result.amount)}: ${result.from.account} (${result.from.profile}) → ${result.to.account} (${result.to.profile}). Đã ghi hai bút toán Góp vốn.`);invalidateLoaded();await load(true);await reloadActivePanels()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}
  });
  $$('.modal-overlay').forEach(o=>o.addEventListener('click',e=>{if(e.target===o){if(o.id==='addTxnModal')resetTransactionEdit();if(o.id==='addProfileModal')$('#profileToken').value='';o.classList.remove('open')}}));
  $$('.w-tab').forEach(t=>t.addEventListener('click',()=>{const p=t.closest('.wallet-panel');$$('.w-tab',p).forEach(x=>x.classList.remove('active'));$$('.w-tab-content',p).forEach(x=>x.classList.remove('active'));t.classList.add('active');$(`#wc-${t.dataset.wtarget}`,p)?.classList.add('active');if(t.dataset.wtarget==='invest'){if(state.investDetailId)showInvestList();loadInvest()}if(t.dataset.wtarget==='insurance'){if(state.insuranceDetailId)showInsuranceList();loadInsurance()}if(t.dataset.wtarget==='cards')loadCards();history.replaceState(null,'',t.dataset.wtarget==='cards'?'#cards':t.dataset.wtarget==='invest'?(state.investDetailId?`#invest-${state.investDetailId}`:'#invest'):t.dataset.wtarget==='insurance'?(state.insuranceDetailId?`#insurance-${state.insuranceDetailId}`:'#insurance'):'#wallet')}));
  $$('.debt-subtab').forEach(t=>t.addEventListener('click',()=>{const p=t.closest('.wallet-panel');$$('.debt-subtab',p).forEach(x=>x.classList.remove('active'));$$('.debt-subtab-content',p).forEach(x=>x.classList.remove('active'));t.classList.add('active');$(`#debt-${t.dataset.debttarget}`,p)?.classList.add('active')}));
  $('#nav-reports').addEventListener('click',()=>openReportView(state.reportView));
  $$('.report-subitem').forEach(item=>item.addEventListener('click',()=>{state.reportView=item.dataset.reportView;$('#nav-reports').click()}));
  // Đặt nhóm thu hồi thủ công (hoặc trở về tự động) cho một khách nợ: lưu ở máy chủ, bút toán dự phòng được cân lại, rồi tải lại báo cáo nợ và chỉ số sức khỏe.
  $('#lendingDebtList').addEventListener('change',async event=>{const select=event.target.closest('[data-debt-level]');if(!select)return;select.disabled=true;$('#healthDebt').innerHTML='<div class="api-empty">Đang tính lại...</div>';try{await api(`/debt-levels/${select.dataset.debtLevel}`,{method:'PUT',body:JSON.stringify({level:select.value==='auto'?null:Number(select.value)})});state.loadedAt.health=0;state.health=null;await loadReportView(true);toast('Đã cập nhật nhóm thu hồi.')}catch(error){toast(error.message,true);await loadReportView(true)}});
  $('#reportNestedLegend').addEventListener('click',event=>{const item=event.target.closest('[data-report-category-filter]');if(!item)return;const filter=parseTransactionCategoryValue(item.dataset.reportCategoryFilter);if(filter.category)openReportHistory(filter.category,filter.subcategory)});
  $('#reportPeriod').addEventListener('change',()=>loadReportView());$('#debtPeriod').addEventListener('change',()=>loadDebtReport());$('#refreshReport').addEventListener('click',refreshCurrentReport);
  ['lendingDebtList','owingDebtList','lendingDoneList','owingDoneList'].forEach(id=>$('#'+id).addEventListener('click',async event=>{const history=event.target.closest('[data-debt-history]');if(history){await openAccountHistory(history.dataset.debtHistory);return}const action=event.target.closest('[data-debt-action]');if(!action)return;state.prefillAccountId=action.dataset.id;resetTransactionEdit();selectType(action.dataset.debtAction);$('#addTxnModal').classList.add('open');$('#txnAmount').focus()}));
  $$('.debt-list-header').forEach(header=>header.addEventListener('click',()=>{const list=header.nextElementSibling;list.classList.toggle('collapsed');const icon=header.querySelector('i');icon.setAttribute('data-lucide',list.classList.contains('collapsed')?'chevron-down':'chevron-up');lucide.createIcons()}));
  const refreshAccounts=()=>{renderAccounts();lucide.createIcons()};
  const handleWalletClick=async event=>{
    const historyLink=event.target.closest('[data-open-account-history]');
    if(historyLink){await openAccountHistory(historyLink.dataset.openAccountHistory);return}
    const openInvest=event.target.closest('[data-open-invest]');if(openInvest){openInvestAccount(openInvest.dataset.openInvest);return}
    const quick=event.target.closest('[data-account-quick]');
    if(quick&&!quick.disabled){resetTransactionEdit();state.prefillAccountId=quick.dataset.id;selectType(quick.dataset.accountQuick);$('#addTxnModal').classList.add('open');$('#txnAmount').focus();return}
    const trigger=event.target.closest('[data-account-menu]');
    if(trigger){event.stopPropagation();const menu=trigger.closest('.account-action-menu');$$('.account-action-menu.open').forEach(item=>{if(item!==menu)item.classList.remove('open')});menu.classList.toggle('open');return}
    const action=event.target.closest('[data-account-action]');if(!action)return;event.stopPropagation();const {id,name}=action.dataset;action.disabled=true;
    try{
      if(action.dataset.accountAction==='edit'){const account=[...state.assets,...state.debts].find(item=>item.id===id);if(!account)throw new Error('Không tìm thấy tài khoản.');openEditAccount(account);action.disabled=false;action.closest('.account-action-menu').classList.remove('open');return}
      if(action.dataset.accountAction==='toggle'){const active=action.dataset.active==='true';if(!confirm(`${active?'Ngừng hoạt động':'Kích hoạt lại'} tài khoản “${name}”? Giao dịch cũ vẫn được giữ lại.`)){action.disabled=false;return}await api(`/accounts/${id}`,{method:'PUT',body:JSON.stringify({active:!active})});toast(active?'Đã ngừng hoạt động tài khoản.':'Đã kích hoạt lại tài khoản.');}
      if(action.dataset.accountAction==='delete'){if(!confirm(`Xóa vĩnh viễn tài khoản “${name}”? Thao tác này không thể hoàn tác và có thể ảnh hưởng các giao dịch liên quan.`)){action.disabled=false;return}await api(`/accounts/${id}`,{method:'DELETE'});toast('Đã xóa tài khoản.');}
      invalidateLoaded();await load(true);await reloadActivePanels();
    }catch(error){toast(error.message,true);action.disabled=false}
  };
  $('#walletTableBody').addEventListener('click',handleWalletClick);$('#otherTableBody').addEventListener('click',handleWalletClick);
  document.addEventListener('click',()=>{$$('.account-action-menu.open').forEach(menu=>menu.classList.remove('open'));$('#profileMenu').classList.remove('open')});
  // Hộp "Chỉnh tài khoản" dùng chung cho danh sách tài khoản và menu của tài khoản đầu tư.
  function openEditAccount(account){state.editingAccountId=account.id;$('#editAccountName').value=account.name;$('#editAccountType').value=account.typeLabel;$('#editAccountActive').value=String(account.active);$('#editAccountNetWorth').checked=account.includeNetWorth;loadEditAccountParent(account);$('#editAccountModal').classList.add('open')}
  async function loadEditAccountParent(account){
    const row=$('#editAccountParentRow'),select=$('#editAccountParent');select.dataset.ready='';row.hidden=!document.body.classList.contains('profile-fund');if(row.hidden)return;
    select.innerHTML='<option value="">Không (tài khoản độc lập)</option>';select.disabled=true;
    try{const data=(await api('/subaccount/options')).data;if(state.editingAccountId!==account.id)return;select.innerHTML='<option value="">Không (tài khoản độc lập)</option>'+data.parents.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');select.value=account.subOf||'';select.dataset.ready='1'}
    catch(error){toast(error.message,true)}finally{select.disabled=false}
  }
  const closeEditAccount=()=>{state.editingAccountId=null;$('#editAccountModal').classList.remove('open')};$('#closeEditAccount').addEventListener('click',closeEditAccount);$('#cancelEditAccount').addEventListener('click',closeEditAccount);$('#saveEditAccount').addEventListener('click',async()=>{const id=state.editingAccountId,name=$('#editAccountName').value.trim(),button=$('#saveEditAccount');if(!id||!name)return toast('Tên tài khoản không được để trống.',true);button.disabled=true;try{await api(`/accounts/${id}`,{method:'PUT',body:JSON.stringify({name,active:$('#editAccountActive').value==='true',includeNetWorth:$('#editAccountNetWorth').checked,...($('#editAccountParent').dataset.ready==='1'?{parentId:$('#editAccountParent').value}:{})})});closeEditAccount();toast('Đã cập nhật tài khoản trong Firefly.');invalidateLoaded();await load(true);await reloadActivePanels()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('.accounts-card .account-list').addEventListener('click',event=>{const row=event.target.closest('[data-open-dashboard-history]');if(row)openAccountHistory(row.dataset.openDashboardHistory)});
  $('#walletSearch').addEventListener('input',()=>{state.accountPage=1;refreshAccounts()}); $('#walletTypeFilter').addEventListener('change',()=>{state.accountPage=1;refreshAccounts()});
  $('#walletViewTabs').addEventListener('click',event=>{const tab=event.target.closest('[data-wallet-view]');if(!tab||tab.dataset.walletView===state.walletView)return;state.walletView=tab.dataset.walletView;state.accountPage=1;refreshAccounts()});
  $('#walletPageSize').addEventListener('change',e=>{state.accountPageSize=Number(e.target.value);state.accountPage=1;refreshAccounts()}); $('#walletFirstPage').addEventListener('click',()=>{state.accountPage=1;refreshAccounts()}); $('#walletPrevPage').addEventListener('click',()=>{state.accountPage--;refreshAccounts()}); $('#walletNextPage').addEventListener('click',()=>{state.accountPage++;refreshAccounts()}); $('#walletLastPage').addEventListener('click',()=>{state.accountPage=Math.ceil(state.assets.length/state.accountPageSize);refreshAccounts()});
  $$('.chart-btn').forEach(button=>button.addEventListener('click',()=>{state.chartMonths=Number(button.dataset.months);$$('.chart-btn').forEach(item=>item.classList.toggle('active',item===button));drawChart()}));
  $('#txnTableBody').addEventListener('click',async event=>{const button=event.target.closest('[data-txn-action]');if(!button)return;const transaction=[...(state.searchResults||[]),...state.txns].find(item=>String(item.id)===button.dataset.id&&String(item.journalId)===button.dataset.journal);if(!transaction)return toast('Không tìm thấy giao dịch.',true);if(button.dataset.txnAction==='clone'){await ensureCategories();return fillTransactionForm(transaction,false)}if(button.dataset.txnAction==='edit'){await ensureCategories();return fillTransactionForm(transaction,true)}if(button.dataset.txnAction==='delete'){if(!confirm(`Xóa giao dịch “${transaction.description}” (${money(transaction.amount)})? Thao tác này không thể hoàn tác.`))return;button.disabled=true;try{await api(`/transactions/${transaction.id}`,{method:'DELETE'});toast('Đã xóa giao dịch.');invalidateLoaded();state.budgetOptions=null;await load(true);await reloadActivePanels()}catch(error){toast(error.message,true);button.disabled=false}}});
  $('#txnInvestNote').addEventListener('click',event=>{const button=event.target.closest('[data-invest-open]');if(button)openInvestAccount(button.dataset.investOpen)});
  $('#txnSearch').addEventListener('input',()=>{clearTimeout(state.searchTimer);const query=$('#txnSearch').value.trim();state.txnPage=1;syncTransactionHash();if(query.length<2){clearSearch();return}state.searchTimer=setTimeout(()=>runSearch(1),400)});$('#txnSearch').addEventListener('keydown',event=>{if(event.key==='Enter'){clearTimeout(state.searchTimer);runSearch(1)}if(event.key==='Escape'){$('#txnSearch').value='';clearSearch();syncTransactionHash()}});$('#txnSearchClear').addEventListener('click',()=>{$('#txnSearch').value='';clearSearch();syncTransactionHash()});$('#txnSearchPrev').addEventListener('click',()=>{if(state.searchMeta&&state.searchMeta.page>1)runSearch(state.searchMeta.page-1)});$('#txnSearchNext').addEventListener('click',()=>{if(state.searchMeta&&state.searchMeta.page<state.searchMeta.pages)runSearch(state.searchMeta.page+1)});$('#txnPeriod').addEventListener('change',async()=>{await loadHistory();syncTransactionHash()});$('#txnAccountFilter').addEventListener('change',async()=>{await loadHistory();syncTransactionHash()});$('#txnTypeFilter').addEventListener('change',()=>{state.txnPage=1;renderTransactions();syncTransactionHash();lucide.createIcons()});$('#txnCategoryFilter').addEventListener('change',()=>{state.txnPage=1;renderTransactions();syncTransactionHash();lucide.createIcons()});$('#txnPageSize').addEventListener('change',e=>{state.txnPageSize=Number(e.target.value);state.txnPage=1;renderTransactions();lucide.createIcons()});$('#txnFirstPage').addEventListener('click',()=>{state.txnPage=1;renderTransactions();lucide.createIcons()});$('#txnPrevPage').addEventListener('click',()=>{state.txnPage--;renderTransactions();lucide.createIcons()});$('#txnNextPage').addEventListener('click',()=>{state.txnPage++;renderTransactions();lucide.createIcons()});$('#txnLastPage').addEventListener('click',()=>{state.txnPage=Math.ceil(state.txns.length/state.txnPageSize);renderTransactions();lucide.createIcons()});$$('[data-refresh-page]').forEach(button=>button.addEventListener('click',async()=>{button.disabled=true;button.classList.add('loading');try{await api('/refresh',{method:'POST'});invalidateLoaded();await load(true);toast('Đã làm mới dữ liệu.')}catch(error){toast(error.message,true)}finally{button.disabled=false;button.classList.remove('loading')}}));
  $('#txnNewDebtorOpen').addEventListener('click',openNewDebtor);
  $('#txnNewDebtorCancel').addEventListener('click',()=>{resetNewDebtor();$('#txnNewDebtorOpen').focus()});
  $('#txnNewDebtorSave').addEventListener('click',createDebtor);
  // Enter tạo khoản nợ (không lưu ghi chép); bỏ qua Enter khi bộ gõ tiếng Việt còn đang kết hợp ký tự.
  $('#txnNewDebtorName').addEventListener('keydown',event=>{if(event.isComposing||event.keyCode===229)return;if(event.key==='Enter'){event.preventDefault();createDebtor()}else if(event.key==='Escape'){event.stopPropagation();resetNewDebtor();$('#txnNewDebtorOpen').focus()}});
  $('#txnMoreDetail').addEventListener('click',()=>{const open=$('#txnAdvanced').hidden;setAdvancedOpen(open);if(open&&state.type==='expense'){ensureBudgetOptions();ensureBillOptions()}});
  $('#budgetMonth').addEventListener('change',loadBudgets);
  // Tài khoản trả/nhận tiền: tài khoản thanh khoản đang hoạt động; hạng mục theo loại thu/chi.
  function fillBillAccountFields(rule){
    const direction=$('#billDirection').value,type=direction==='income'?'income':'expense',accounts=state.assets.filter(item=>item.active&&isLiquidAccount(item)),selectedCategory=rule?.category??$('#billCategory').value;
    // Giống form Thêm ghi chép: bỏ hạng mục chuyển vốn/nội bộ, xếp hạng mục hay dùng lên đầu (hạng mục đang chọn của hóa đơn cũ vẫn giữ lại).
    const categories=state.categories.filter(item=>item.types?.includes(type)&&(!item.capital||item.name===selectedCategory)).sort((a,b)=>(b.usage?.[type]||0)-(a.usage?.[type]||0)||a.name.localeCompare(b.name,'vi'));
    $('#billAccountLabel').textContent=direction==='income'?'Nhận vào tài khoản':direction==='invest'?'Chuyển từ tài khoản':'Trả từ tài khoản';
    // Chuyển vào tài khoản đầu tư là chuyển khoản nên không có hạng mục; chỉ chứng khoán và bất động sản (vàng, ngoại tệ cần số lượng và giá nên ghi tay).
    const targets=state.assets.filter(item=>item.active&&['securities','realEstate'].includes(item.group)),currentTarget=rule?.targetId??$('#billTarget').value;
    $('#billTargetRow').hidden=direction!=='invest';$('#billCategoryRow').hidden=direction==='invest';$('#billCategoryChips').hidden=direction==='invest';
    $('#billTarget').innerHTML='<option value="">Chọn tài khoản đầu tư</option>'+targets.map(item=>`<option value="${item.id}">${esc(item.name)} (${money(item.balance)})</option>`).join('');
    if(currentTarget&&targets.some(item=>String(item.id)===String(currentTarget)))$('#billTarget').value=String(currentTarget);
    const currentAccount=rule?.accountId??$('#billAccount').value,currentCategory=rule?.category??$('#billCategory').value;
    $('#billAccount').innerHTML='<option value="">Chọn tài khoản</option>'+accounts.map(item=>`<option value="${item.id}">${esc(item.name)} (${money(item.balance)})</option>`).join('');
    $('#billCategory').innerHTML='<option value="">Không chọn hạng mục</option>'+categories.map(item=>`<option value="${esc(item.name)}">${esc(item.name)}</option>`).join('');
    if(currentAccount&&accounts.some(item=>String(item.id)===String(currentAccount)))$('#billAccount').value=String(currentAccount);
    if(currentCategory&&categories.some(item=>item.name===currentCategory))$('#billCategory').value=currentCategory;
    $('#billCategoryChips').innerHTML=categories.filter(item=>!item.capital&&(item.usage?.[type]||0)>0).slice(0,8).map(item=>`<button type="button" data-bill-category="${esc(item.name)}" title="Đã dùng ${item.usage[type]} lần">${categoryIcon(item.name)} ${esc(item.name)}</button>`).join('');
    syncBillCategoryChips();lucide.createIcons();
    fillBillSubcategories(rule?.subcategory??'');
  }
  const syncBillCategoryChips=()=>$$('[data-bill-category]',$('#billCategoryChips')).forEach(button=>button.classList.toggle('active',button.dataset.billCategory===$('#billCategory').value));
  $('#billCategoryChips').addEventListener('click',event=>{const button=event.target.closest('[data-bill-category]');if(!button)return;$('#billCategory').value=button.dataset.billCategory;syncBillCategoryChips();fillBillSubcategories()});
  // Hạng mục con theo hạng mục cha (cùng danh mục với form ghi chép).
  function fillBillSubcategories(selected=''){
    const children=taxonomyChildren($('#billCategory').value),select=$('#billSubcategory');
    select.disabled=!children.length;
    select.innerHTML=children.length?'<option value="">Không chọn hạng mục con</option>'+children.map(item=>`<option value="${esc(item.name)}">${esc(item.name)}</option>`).join(''):'<option value="">Không có hạng mục con</option>';
    if(selected&&children.some(item=>item.name===selected))select.value=selected;
  }
  const openBillModal=async bill=>{state.editingBillId=bill?.id||null;$('#billModalTitle').textContent=bill?'Chỉnh sửa hóa đơn định kỳ':'Thêm hóa đơn định kỳ';
    const rule=bill?.rule||null,amount=bill?(rule?.amount||(bill.amountMin===bill.amountMax?bill.amountMin:Math.round((bill.amountMin+bill.amountMax)/2))):'';
    $('#billName').value=bill?.name||'';$('#billAmount').value=amount;$('#billDate').value=bill?.date||isoDate();$('#billRepeat').value=bill?.repeatFreq||'monthly';
    $('#billSkip').value=bill?.skip??0;$('#billActive').value=String(bill?bill.active:true);$('#billNotes').value=bill?.notes||'';
    $('#billDirection').value=rule?.direction||'expense';$('#billAuto').checked=bill?Boolean(rule?.auto):true;
    $('#billAccount').innerHTML='<option value="">Đang tải...</option>';$('#billCategory').innerHTML='';
    $('#addBillModal').classList.add('open');$('#billName').focus();
    try{if(!state.assets.length)state.assets=(await api('/accounts?type=asset')).data;await ensureCategories();fillBillAccountFields(rule)}catch(error){toast(`Không tải được danh sách tài khoản: ${error.message}`,true)}};
  $('#billDirection').addEventListener('change',()=>fillBillAccountFields(null));
  $('#billCategory').addEventListener('change',()=>{syncBillCategoryChips();fillBillSubcategories()});
  $('#runBillsNow').addEventListener('click',async()=>{const button=$('#runBillsNow');button.disabled=true;try{const result=await api('/bills/run',{method:'POST',body:'{}'});const posted=result.data.posted;toast(posted.length?`Đã ghi ${posted.length} kỳ đến hạn: ${posted.map(item=>`${item.bill} (${formatDay(item.due)})`).join(', ')}.`:'Không có kỳ nào đến hạn cần ghi.');invalidateLoaded();await loadBills()}catch(error){toast(error.message,true)}finally{button.disabled=false}});
  const closeBillModal=()=>{state.editingBillId=null;$('#addBillModal').classList.remove('open')};
  $('#openAddBill').addEventListener('click',()=>openBillModal(null));
  $('#closeAddBill').addEventListener('click',closeBillModal);$('#cancelAddBill').addEventListener('click',closeBillModal);
  $('#billMonth').addEventListener('change',loadBills);
  $('#saveBill').addEventListener('click',async()=>{
    const button=$('#saveBill'),editingId=state.editingBillId;
    const payload={name:$('#billName').value.trim(),amountMin:Number($('#billAmount').value),amountMax:Number($('#billAmount').value),date:$('#billDate').value,repeatFreq:$('#billRepeat').value,skip:Number($('#billSkip').value)||0,active:$('#billActive').value==='true',notes:$('#billNotes').value.trim(),rule:{auto:$('#billAuto').checked,direction:$('#billDirection').value,accountId:$('#billAccount').value,targetId:$('#billTarget').value,category:$('#billCategory').value,subcategory:$('#billSubcategory').value,amount:0}};
    if(!payload.name)return toast('Vui lòng nhập tên hóa đơn.',true);
    if(!(payload.amountMin>0))return toast('Số tiền mỗi kỳ phải lớn hơn 0.',true);
    if(!payload.date)return toast('Vui lòng chọn ngày đến hạn.',true);
    if(!payload.rule.accountId)return toast(payload.rule.direction==='income'?'Vui lòng chọn tài khoản nhận tiền.':payload.rule.direction==='invest'?'Vui lòng chọn tài khoản nguồn.':'Vui lòng chọn tài khoản trả tiền.',true);
    if(payload.rule.direction==='invest'&&!payload.rule.targetId)return toast('Vui lòng chọn tài khoản đầu tư nhận tiền.',true);
    button.disabled=true;
    try{await api(editingId?`/bills/${editingId}`:'/bills',{method:editingId?'PUT':'POST',body:JSON.stringify(payload)});toast(editingId?'Đã cập nhật hóa đơn.':'Đã thêm hóa đơn.');closeBillModal();state.billOptions=null;await loadBills()}
    catch(error){toast(error.message,true)}finally{button.disabled=false}});
  $('#billList').addEventListener('click',async event=>{
    const action=event.target.closest('[data-bill-action]');if(!action)return;
    const bill=state.bills.find(item=>String(item.id)===action.dataset.id);if(!bill)return;
    if(action.dataset.billAction==='edit')return openBillModal(bill);
    if(action.dataset.billAction==='pay'){
      const toInvest=bill.rule?.direction==='invest';
      resetTransactionEdit();state.prefillAccountId=null;selectType(toInvest?'transfer':'expense');
      setAmountInput(Math.round(bill.amountAvg||bill.amountMax||bill.amountMin)||'');
      $('#txnNote').value=bill.name;
      if(toInvest){ensureAccountOption($('#txnSourceAccount'),bill.rule.accountId);ensureAccountOption($('#txnDestinationAccount'),bill.rule.targetId);$('#txnSourceAccount').value=String(bill.rule.accountId);$('#txnDestinationAccount').value=String(bill.rule.targetId)}
      else{await ensureBillOptions();$('#txnBill').value=String(bill.id);setAdvancedOpen(true)}
      $('#addTxnModal').classList.add('open');ensureCategories();$('#txnAmount').focus();return;
    }
    if(action.dataset.billAction==='delete'){
      if(!confirm(`Xóa hóa đơn định kỳ “${bill.name}”? Các giao dịch đã ghi vẫn được giữ lại.`))return;
      action.disabled=true;
      try{await api(`/bills/${bill.id}`,{method:'DELETE'});toast('Đã xóa hóa đơn.');state.billOptions=null;await loadBills()}catch(error){toast(error.message,true);action.disabled=false}
    }
  });
  const initialHash=location.hash.slice(1),[initialPage,initialQuery='']=initialHash.split('?'),legacyHome=initialPage==='health'||initialPage==='reports-health',initialReport=legacyHome?null:initialPage.match(/^reports-(\w+)$/);if(initialPage==='transactions'&&initialQuery){const params=new URLSearchParams(initialQuery),period=params.get('period'),type=params.get('type'),category=params.get('category')||'',subcategory=params.get('subcategory')||'';if(period&&[...$('#txnPeriod').options].some(option=>option.value===period))$('#txnPeriod').value=period;if(type&&[...$('#txnTypeFilter').options].some(option=>option.value===type))$('#txnTypeFilter').value=type;if(category)$('#txnCategoryFilter').dataset.pending=transactionCategoryValue(category,subcategory);$('#txnSearch').value=params.get('search')||''}if(initialReport){state.reportView=initialReport[1];$('#nav-reports').click()}else if(/^settings(-\w+)?$/.test(initialPage)){if(initialPage.length>8&&SETTINGS_SECTIONS.some(item=>item.key===initialPage.slice(9)))state.settingsSection=initialPage.slice(9);$('#nav-settings').click()}else if(initialPage==='cards'){openCardsTab()}else if(/^invest(-\d+)?$/.test(initialPage)){openInvestTab();if(initialPage.length>6)state.investDetailId=initialPage.slice(7)}else if(/^insurance(-\d+)?$/.test(initialPage)){openInsuranceTab();if(initialPage.length>9)state.insuranceDetailId=initialPage.slice(10)}else if(['dashboard','wallet','transactions','bills','reports'].includes(initialPage)||legacyHome)$(`#nav-${legacyHome?'dashboard':initialPage}`)?.click();
  if(initialPage==='add-transaction'){$('#nav-transactions')?.click();selectType('expense');$('#addTxnModal').classList.add('open');ensureCategories()}
  $('#txnDate').addEventListener('blur',()=>{const parsed=parseVietnamDateTime($('#txnDate').value);if(parsed)$('#txnDate').value=parsed.display});
  $('#txnDatePickerBtn').addEventListener('click',()=>{const picker=$('#txnDatePicker'),parsed=parseVietnamDateTime($('#txnDate').value);picker.value=parsed?parsed.iso:formatDateTimeLocal(new Date());try{picker.showPicker()}catch{picker.focus()}});
  $('#txnDatePicker').addEventListener('change',event=>{const match=event.target.value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);if(!match)return;const [year,month,day,hour,minute]=match.slice(1).map(Number);$('#txnDate').value=formatVietnamDateTime(new Date(year,month-1,day,hour,minute))});
  const now=new Date();$('#txnMonth').value=currentMonth();$('#budgetMonth').value=currentMonth();$('#billMonth').value=currentMonth();$('#txnDate').value=formatVietnamDateTime(now); attachStaticTips();lucide.createIcons();state.booted=true;loadProfiles();load().then(ensureCategories);
});
