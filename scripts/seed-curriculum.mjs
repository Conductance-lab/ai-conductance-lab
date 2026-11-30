// 补齐缺失门类的数据播种器（紧凑格式 → 追加进 data/*.json）
//
// 用法：
//   node scripts/seed-curriculum.mjs              # dry-run：只校验与统计
//   node scripts/seed-curriculum.mjs --apply      # 追加写入 data/*.json
//
// 设计要点：
//   ① 追加是**文本级插入**（在数组结尾 `]` 前插行），保留原文件的手工排版，不重新序列化整个文件。
//   ② 前置引用可以用「新节点 id」或「已有节点的中文名」，脚本负责解析并**校验存在性/唯一性**。
//   ③ 写后立即回读 JSON.parse 校验并在失败时抛错 —— 不再出现"写坏文件却无报错"。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const readJson = p => JSON.parse(readFileSync(join(root, 'data', p), 'utf8'))

const nodesPath = join(root, 'data', 'nodes.json')
const edgesPath = join(root, 'data', 'edges.json')
const coursesPath = join(root, 'data', 'courses.json')

// --repair：把数组结尾多出的尾随逗号 `…,]` 修掉。
// 放在最前面，不依赖任何数据加载 —— 文件损坏时也能自救。
if (process.argv.includes('--repair')) {
  for (const p of [nodesPath, edgesPath, coursesPath]) {
    let t = readFileSync(p, 'utf8')
    const before = t
    // 先删掉含 undefined 的破损行（播种出错时的产物）
    const kept = t.split('\n').filter(l => !/:\s*undefined/.test(l) && !/\[undefined\]/.test(l))
    t = kept.join('\n')
    t = t.replace(/,(\s*\]\s*\}\s*)$/, '$1').replace(/,(\s*\]\s*)$/, '$1')
    writeFileSync(p, t, 'utf8')
    const back = JSON.parse(readFileSync(p, 'utf8'))
    const cnt = Array.isArray(back) ? back.length : back.edges?.length ?? back.courses?.length
    console.log(
      `repair ${p.split(/[\\/\\]/).pop()} → ${cnt} 条` +
      (before === t ? '（无改动）' : '（已修）'),
    )
  }
  process.exit(0)
}

// ════════════════════════════════════════════════════════════════════════════
//  种子数据：每门课 = { id, name, nameEn, disciplines, prereqCourses, tag, nodes }
//  节点 = [id, 中文名, 英文名, 前置[]]；前置写「新节点 id」或「已有节点中文名」
// ════════════════════════════════════════════════════════════════════════════
const SEED = [
  // ────────────────────────────── 01 哲学 · 0101 哲学类 ──────────────────────────────
  {
    id: 'philosophy_intro', name: '哲学导论', nameEn: 'Introduction to Philosophy',
    disciplines: ['0101'], prereqCourses: [], tag: '哲学',
    nodes: [
      ['phi_what', '哲学与哲学问题', 'Philosophy and Its Problems', ['议论文与论述类文本写作']],
      ['phi_metaphysics', '形而上学与本体论', 'Metaphysics and Ontology', ['phi_what']],
      ['phi_epistemology', '认识论与知识', 'Epistemology and Knowledge', ['phi_what']],
      ['phi_mind', '心灵哲学与意识', 'Philosophy of Mind and Consciousness', ['phi_metaphysics', 'phi_epistemology']],
      ['phi_ethics_basic', '伦理学基本问题', 'Basic Problems of Ethics', ['phi_what']],
      ['phi_value', '价值论与价值多元', 'Value Theory and Value Pluralism', ['phi_ethics_basic']],
      ['phi_political', '政治哲学与正义', 'Political Philosophy and Justice', ['phi_ethics_basic']],
      ['phi_science', '科学哲学', 'Philosophy of Science', ['phi_epistemology']],
      ['phi_religion', '宗教哲学', 'Philosophy of Religion', ['phi_metaphysics']],
      ['phi_language', '语言哲学', 'Philosophy of Language', ['phi_epistemology']],
      ['phi_hist_method', '哲学史研究方法', 'Methods in the History of Philosophy', ['phi_what']],
      ['phi_cn_trait', '中国哲学的特质', 'Characteristics of Chinese Philosophy', ['phi_hist_method']],
      ['phi_west_trait', '西方哲学的特质', 'Characteristics of Western Philosophy', ['phi_hist_method']],
      ['phi_contemporary', '当代哲学议题', 'Contemporary Philosophical Issues', ['phi_mind', 'phi_cn_trait']],
    ],
  },
  {
    id: 'logic', name: '逻辑学', nameEn: 'Logic',
    disciplines: ['0101'], prereqCourses: [], tag: '哲学',
    nodes: [
      ['log_proposition', '命题逻辑', 'Propositional Logic', ['常用逻辑用语']],
      ['log_predicate', '谓词逻辑与量词', 'Predicate Logic and Quantifiers', ['log_proposition']],
      ['log_inference', '推理规则与自然演绎', 'Inference Rules and Natural Deduction', ['log_predicate']],
      ['log_relation', '关系与函数', 'Relations and Functions', ['log_predicate']],
      ['log_modal', '模态逻辑', 'Modal Logic', ['log_inference']],
      ['log_inductive', '归纳逻辑与归纳推理', 'Inductive Logic', ['log_inference']],
      ['log_fallacy', '谬误与批判性思维', 'Fallacies and Critical Thinking', ['log_inference']],
      ['log_proof', '证明方法与构造性证明', 'Proof Methods and Constructive Proof', ['log_inference']],
      ['log_paradox', '悖论与自指', 'Paradox and Self-Reference', ['log_proposition']],
      ['log_metalogic', '元逻辑：可靠性与完备性', 'Metalogic: Soundness and Completeness', ['log_inference']],
      ['log_nonclassical', '非经典逻辑', 'Non-Classical Logics', ['log_modal']],
      ['log_applied', '逻辑在法律与计算中的应用', 'Logic in Law and Computing', ['log_fallacy']],
    ],
  },
  {
    id: 'ethics', name: '伦理学', nameEn: 'Ethics',
    disciplines: ['0101'], prereqCourses: ['philosophy_intro'], tag: '哲学',
    nodes: [
      ['eth_normative', '规范伦理学', 'Normative Ethics', ['phi_ethics_basic']],
      ['eth_consequentialism', '功利主义与后果论', 'Consequentialism and Utilitarianism', ['eth_normative']],
      ['eth_deontology', '义务论与康德伦理学', 'Deontology and Kantian Ethics', ['eth_normative']],
      ['eth_virtue', '德性伦理学', 'Virtue Ethics', ['eth_normative']],
      ['eth_meta', '元伦理学', 'Metaethics', ['eth_normative']],
      ['eth_bioethics', '生命伦理与医学伦理', 'Bioethics and Medical Ethics', ['eth_normative']],
      ['eth_environment', '环境伦理与环境正义', 'Environmental Ethics and Justice', ['eth_bioethics']],
      ['eth_technology', '科技伦理与人工智能伦理', 'Ethics of Technology and AI', ['eth_bioethics']],
      ['eth_business', '商业伦理', 'Business Ethics', ['eth_bioethics']],
      ['eth_confucian', '儒家伦理与修身', 'Confucian Ethics and Self-Cultivation', ['eth_virtue']],
      ['eth_justice', '分配正义与社会公平', 'Distributive Justice and Social Fairness', ['eth_consequentialism', 'eth_deontology']],
      ['eth_moral_psych', '道德心理学与道德发展', 'Moral Psychology and Development', ['eth_meta']],
    ],
  },
  {
    id: 'philosophy_history', name: '中西哲学史', nameEn: 'History of Chinese and Western Philosophy',
    disciplines: ['0101'], prereqCourses: ['philosophy_intro'], tag: '哲学',
    nodes: [
      ['phh_preqin', '先秦诸子哲学', 'Pre-Qin Chinese Philosophy', ['phi_hist_method']],
      ['phh_han_tang', '汉唐哲学与佛学', 'Han-Tang Philosophy and Buddhism', ['phh_preqin']],
      ['phh_song_ming', '宋明理学', 'Neo-Confucianism', ['phh_han_tang']],
      ['phh_modern_cn', '近现代中国哲学', 'Modern Chinese Philosophy', ['phh_song_ming']],
      ['phh_greek', '古希腊哲学', 'Ancient Greek Philosophy', ['phi_hist_method']],
      ['phh_medieval', '中世纪与经院哲学', 'Medieval and Scholastic Philosophy', ['phh_greek']],
      ['phh_modern_west', '经验论与唯理论', 'Empiricism and Rationalism', ['phh_medieval']],
      ['phh_kant', '康德与德国古典哲学', 'Kant and German Idealism', ['phh_modern_west']],
      ['phh_19c', '19 世纪哲学与存在主义', '19th-Century Philosophy and Existentialism', ['phh_kant']],
      ['phh_20c', '分析哲学与现象学', 'Analytic Philosophy and Phenomenology', ['phh_19c']],
      ['phh_compare', '中西哲学比较', 'Comparative Chinese-Western Philosophy', ['phh_modern_cn', 'phh_20c']],
      ['phh_marxist', '马克思主义哲学史', 'History of Marxist Philosophy', ['phh_kant']],
    ],
  },

  // ────────────────────────────── 02 经济学 ──────────────────────────────
  {
    id: 'microeconomics', name: '微观经济学', nameEn: 'Microeconomics',
    disciplines: ['0201'], prereqCourses: ['math_hs'], tag: '经济学',
    nodes: [
      ['mic_demand_supply', '需求、供给与市场均衡', 'Demand, Supply and Market Equilibrium', ['函数概念与性质']],
      ['mic_elasticity', '弹性理论', 'Elasticity', ['mic_demand_supply']],
      ['mic_consumer', '消费者行为与效用论', 'Consumer Behavior and Utility', ['mic_demand_supply']],
      ['mic_production', '生产与成本理论', 'Production and Cost Theory', ['mic_consumer']],
      ['mic_market_structure', '市场结构与厂商均衡', 'Market Structure and Firm Equilibrium', ['mic_production']],
      ['mic_oligopoly', '博弈论与寡头市场', 'Game Theory and Oligopoly', ['mic_market_structure']],
      ['mic_factor', '要素市场与收入分配', 'Factor Markets and Income Distribution', ['mic_production']],
      ['mic_welfare', '福利经济学与市场失灵', 'Welfare Economics and Market Failure', ['mic_market_structure']],
      ['mic_public_goods', '公共品与外部性', 'Public Goods and Externalities', ['mic_welfare']],
      ['mic_information', '信息不对称与激励', 'Information Asymmetry and Incentives', ['mic_welfare']],
      ['mic_general_equilibrium', '一般均衡理论', 'General Equilibrium Theory', ['mic_welfare']],
      ['mic_behavioral', '行为经济学', 'Behavioral Economics', ['mic_consumer']],
    ],
  },
  {
    id: 'macroeconomics', name: '宏观经济学', nameEn: 'Macroeconomics',
    disciplines: ['0201'], prereqCourses: ['microeconomics'], tag: '经济学',
    nodes: [
      ['mac_gdp', '国民收入核算', 'National Income Accounting', ['mic_demand_supply']],
      ['mac_income_expenditure', '收入-支出模型', 'Income-Expenditure Model', ['mac_gdp']],
      ['mac_is_lm', 'IS-LM 模型', 'IS-LM Model', ['mac_income_expenditure']],
      ['mac_as_ad', 'AS-AD 模型与总供求', 'AS-AD Model', ['mac_is_lm']],
      ['mac_unemployment', '失业与通货膨胀', 'Unemployment and Inflation', ['mac_gdp']],
      ['mac_phillips', '菲利普斯曲线', 'Phillips Curve', ['mac_unemployment']],
      ['mac_consumption', '消费理论与生命周期假说', 'Consumption Theory and Life Cycle Hypothesis', ['mac_income_expenditure']],
      ['mac_investment', '投资理论与 q 理论', 'Investment Theory and Tobin\u2019s q', ['mac_income_expenditure']],
      ['mac_growth', '经济增长理论', 'Economic Growth Theory', ['mac_gdp']],
      ['mac_cycle', '经济周期理论', 'Business Cycle Theory', ['mac_as_ad']],
      ['mac_fiscal', '财政政策', 'Fiscal Policy', ['mac_is_lm']],
      ['mac_monetary', '货币政策', 'Monetary Policy', ['mac_is_lm']],
      ['mac_open', '开放经济与汇率制度', 'Open Economy and Exchange Rate Regimes', ['mac_is_lm']],
    ],
  },
  {
    id: 'econometrics', name: '计量经济学', nameEn: 'Econometrics',
    disciplines: ['0201'], prereqCourses: ['microeconomics', 'math_probability'], tag: '经济学',
    nodes: [
      ['eco_data', '经济数据类型与统计基础', 'Economic Data Types and Statistical Foundations', ['数理统计基础']],
      ['eco_ols', '一元线性回归', 'Simple Linear Regression', ['eco_data', '回归分析与方差分析']],
      ['eco_multiple', '多元线性回归', 'Multiple Linear Regression', ['eco_ols']],
      ['eco_gauss_markov', '经典假设与高斯-马尔可夫定理', 'Classical Assumptions and Gauss-Markov Theorem', ['eco_multiple']],
      ['eco_inference', '回归的假设检验与置信区间', 'Inference in Regression', ['eco_multiple']],
      ['eco_hetero', '异方差与加权最小二乘', 'Heteroskedasticity and Weighted Least Squares', ['eco_gauss_markov']],
      ['eco_autocorr', '自相关与序列相关', 'Autocorrelation and Serial Correlation', ['eco_gauss_markov']],
      ['eco_multicollinearity', '多重共线性', 'Multicollinearity', ['eco_gauss_markov']],
      ['eco_iv', '工具变量与两阶段最小二乘', 'Instrumental Variables and 2SLS', ['eco_hetero']],
      ['eco_panel', '面板数据模型', 'Panel Data Models', ['eco_multiple']],
      ['eco_time_series', '时间序列与平稳性', 'Time Series and Stationarity', ['eco_autocorr']],
      ['eco_causal', '双重差分与因果推断', 'Difference-in-Differences and Causal Inference', ['eco_iv']],
    ],
  },
  {
    id: 'public_finance', name: '财政学', nameEn: 'Public Finance',
    disciplines: ['0202'], prereqCourses: ['macroeconomics'], tag: '财政学',
    nodes: [
      ['fin_public_sector', '政府职能与公共部门', 'Government Functions and the Public Sector', ['国民收入核算']],
      ['fin_public_goods', '公共品供给与最优规模', 'Public Good Provision', ['fin_public_sector', '公共品与外部性']],
      ['fin_expenditure', '财政支出结构与绩效评价', 'Public Expenditure and Performance', ['fin_public_sector']],
      ['fin_tax_principle', '税收原理与税收原则', 'Principles of Taxation', ['fin_public_sector']],
      ['fin_tax_incidence', '税负转嫁与归宿', 'Tax Incidence', ['fin_tax_principle']],
      ['fin_tax_types', '主要税种：增值税与所得税', 'Major Taxes: VAT and Income Tax', ['fin_tax_principle']],
      ['fin_debt', '公债与政府债务管理', 'Public Debt Management', ['fin_expenditure']],
      ['fin_budget', '预算制度与财政体制', 'Budgeting and Fiscal Institutions', ['fin_public_sector']],
      ['fin_federalism', '政府间财政关系', 'Fiscal Federalism', ['fin_budget']],
      ['fin_policy', '财政政策与宏观调控', 'Fiscal Policy and Macro Control', ['fin_budget', 'IS-LM 模型']],
      ['fin_local', '地方财政与转移支付', 'Local Finance and Intergovernmental Transfers', ['fin_federalism']],
    ],
  },
  {
    id: 'money_banking', name: '货币金融学', nameEn: 'Money and Banking',
    disciplines: ['0203'], prereqCourses: ['macroeconomics'], tag: '金融学',
    nodes: [
      ['mb_money', '货币与货币制度', 'Money and Monetary Systems', ['国民收入核算']],
      ['mb_system', '金融体系与金融机构', 'Financial System and Institutions', ['mb_money']],
      ['mb_interest', '利率与利率决定理论', 'Interest Rates and Their Determination', ['mb_money']],
      ['mb_bank', '商业银行与信用创造', 'Commercial Banks and Credit Creation', ['mb_system']],
      ['mb_central_bank', '中央银行与货币政策工具', 'Central Banking and Policy Tools', ['mb_bank']],
      ['mb_money_supply', '货币供给与货币乘数', 'Money Supply and the Money Multiplier', ['mb_bank']],
      ['mb_money_demand', '货币需求理论', 'Money Demand Theory', ['mb_money']],
      ['mb_inflation', '通货膨胀与币值稳定', 'Inflation and Price Stability', ['mb_money_supply']],
      ['mb_market', '金融市场与金融工具', 'Financial Markets and Instruments', ['mb_system']],
      ['mb_regulation', '金融监管与系统性风险', 'Financial Regulation and Systemic Risk', ['mb_bank']],
      ['mb_exchange', '汇率与国际收支', 'Exchange Rates and the Balance of Payments', ['mb_interest']],
    ],
  },
  {
    id: 'investment', name: '证券投资学', nameEn: 'Securities Investment',
    disciplines: ['0203'], prereqCourses: ['money_banking', 'math_probability'], tag: '金融学',
    nodes: [
      ['inv_securities', '证券与证券市场', 'Securities and Securities Markets', ['金融体系与金融机构']],
      ['inv_stock', '股票估值模型', 'Stock Valuation Models', ['inv_securities']],
      ['inv_bond', '债券定价与久期', 'Bond Pricing and Duration', ['inv_securities']],
      ['inv_portfolio', '投资组合理论与有效前沿', 'Portfolio Theory and the Efficient Frontier', ['inv_stock', '数学期望与方差']],
      ['inv_capm', '资本资产定价模型', 'Capital Asset Pricing Model', ['inv_portfolio']],
      ['inv_apt', '套利定价与多因子模型', 'APT and Multi-Factor Models', ['inv_capm']],
      ['inv_efficient_market', '有效市场假说', 'Efficient Market Hypothesis', ['inv_portfolio']],
      ['inv_fundamental', '基本面分析', 'Fundamental Analysis', ['inv_stock']],
      ['inv_technical', '技术分析与量化交易', 'Technical Analysis and Quantitative Trading', ['inv_securities']],
      ['inv_derivative', '衍生品与期权定价', 'Derivatives and Option Pricing', ['inv_bond']],
      ['inv_risk', '风险管理与绩效评价', 'Risk Management and Performance Evaluation', ['inv_capm']],
    ],
  },
  {
    id: 'international_trade', name: '国际贸易学', nameEn: 'International Trade',
    disciplines: ['0204'], prereqCourses: ['microeconomics', 'macroeconomics'], tag: '国际经济与贸易',
    nodes: [
      ['it_theory', '古典与新古典贸易理论', 'Classical and Neoclassical Trade Theory', ['需求、供给与市场均衡']],
      ['it_factor', '要素禀赋理论', 'Factor Endowment Theory', ['it_theory']],
      ['it_scale', '规模经济与产业内贸易', 'Economies of Scale and Intra-Industry Trade', ['it_theory']],
      ['it_policy', '贸易政策与关税', 'Trade Policy and Tariffs', ['it_theory']],
      ['it_non_tariff', '非关税壁垒与贸易摩擦', 'Non-Tariff Barriers and Trade Frictions', ['it_policy']],
      ['it_wto', '多边贸易体制与 WTO', 'Multilateral Trading System and the WTO', ['it_policy']],
      ['it_regional', '区域经济一体化', 'Regional Economic Integration', ['it_wto']],
      ['it_balance', '国际收支与汇率制度', 'Balance of Payments and Exchange Rate Regimes', ['汇率与国际收支']],
      ['it_fdi', '跨国公司与对外直接投资', 'Multinational Firms and FDI', ['it_scale']],
      ['it_gvc', '全球价值链与供应链', 'Global Value Chains and Supply Chains', ['it_scale']],
      ['it_digital', '数字贸易与服务贸易', 'Digital and Services Trade', ['it_gvc']],
    ],
  },

  // ────────────────────────────── 03 法学 ──────────────────────────────
  {
    id: 'jurisprudence', name: '法理学', nameEn: 'Jurisprudence',
    disciplines: ['0301'], prereqCourses: [], tag: '法学',
    nodes: [
      ['law_nature', '法的本质与特征', 'Nature and Characteristics of Law', ['议论文与论述类文本写作']],
      ['law_source', '法的渊源与效力', 'Sources and Validity of Law', ['law_nature']],
      ['law_system', '法律体系与法律部门', 'Legal System and Branches of Law', ['law_source']],
      ['law_rule', '法律规则与法律原则', 'Legal Rules and Principles', ['law_system']],
      ['law_relation', '法律关系与法律事实', 'Legal Relations and Juridical Facts', ['law_rule']],
      ['law_right', '权利与义务', 'Rights and Duties', ['law_relation']],
      ['law_liability', '法律责任与法律制裁', 'Legal Liability and Sanctions', ['law_relation']],
      ['law_interpret', '法律解释与法律推理', 'Legal Interpretation and Reasoning', ['law_rule']],
      ['law_method', '法学方法与法律论证', 'Legal Method and Argumentation', ['law_interpret']],
      ['law_justice', '法与正义', 'Law and Justice', ['law_right']],
      ['law_rule_of_law', '法治与依法治国', 'Rule of Law', ['law_justice']],
      ['law_schools', '法学流派与实证主义', 'Schools of Legal Thought and Positivism', ['law_method']],
    ],
  },
  {
    id: 'constitutional_law', name: '宪法学', nameEn: 'Constitutional Law',
    disciplines: ['0301'], prereqCourses: ['jurisprudence'], tag: '法学',
    nodes: [
      ['law_constitution', '宪法的地位与原则', 'Status and Principles of the Constitution', ['law_source']],
      ['law_basic_rights', '公民基本权利与义务', 'Fundamental Rights and Duties of Citizens', ['law_constitution']],
      ['law_state_form', '国家形式与国家结构', 'Forms of State and State Structure', ['law_constitution']],
      ['law_state_organ', '国家机构与权力配置', 'State Organs and Distribution of Power', ['law_constitution']],
      ['law_legislation', '立法体制与法律位阶', 'Legislative System and Hierarchy of Norms', ['law_source']],
      ['law_constitution_amend', '宪法修改与解释', 'Constitutional Amendment and Interpretation', ['law_constitution']],
      ['law_constitution_review', '合宪性审查程序', 'Constitutionality Review', ['law_constitution_amend']],
      ['law_election', '选举制度与代表制', 'Electoral Systems and Representation', ['law_state_organ']],
      ['law_national_symbol', '国家标志与象征', 'National Symbols', ['law_state_form']],
      ['law_central_local', '中央与地方关系', 'Central-Local Relations', ['law_state_organ']],
      ['law_local_gov', '地方制度与自治', 'Local Government and Autonomy', ['law_central_local']],
      ['law_constitution_case', '宪法事例分析', 'Constitutional Case Analysis', ['law_constitution_review']],
    ],
  },
  {
    id: 'civil_law', name: '民法学', nameEn: 'Civil Law',
    disciplines: ['0301'], prereqCourses: ['jurisprudence'], tag: '法学',
    nodes: [
      ['law_civil_subject', '民事主体与民事能力', 'Civil Subjects and Capacity', ['law_relation']],
      ['law_civil_act', '民事法律行为与代理', 'Civil Juridical Acts and Agency', ['law_civil_subject']],
      ['law_civil_time', '诉讼时效与期限', 'Limitation of Actions', ['law_civil_act']],
      ['law_property', '物权与所有权', 'Real Rights and Ownership', ['law_civil_subject']],
      ['law_possession', '占有与物权变动', 'Possession and Change of Real Rights', ['law_property']],
      ['law_security', '担保物权与担保', 'Security Interests and Guarantees', ['law_property']],
      ['law_contract', '合同的订立与效力', 'Formation and Validity of Contracts', ['law_civil_act']],
      ['law_contract_perform', '合同履行与违约责任', 'Performance and Breach of Contract', ['law_contract']],
      ['law_contract_types', '典型合同分则', 'Specific Types of Contracts', ['law_contract_perform']],
      ['law_tort', '侵权责任与归责原则', 'Tort Liability and Attribution Principles', ['law_civil_subject']],
      ['law_damages', '损害赔偿与救济', 'Damages and Remedies', ['law_tort', 'law_contract_perform']],
      ['law_unjust', '不当得利与无因管理', 'Unjust Enrichment and Negotiorum Gestio', ['law_damages']],
      ['law_personality', '人格权与个人信息保护', 'Personality Rights and Personal Data Protection', ['law_civil_subject']],
      ['law_marriage', '婚姻家庭与夫妻财产', 'Marriage, Family and Marital Property', ['law_civil_act']],
      ['law_inherit', '继承与遗嘱', 'Succession and Wills', ['law_marriage']],
      ['law_civil_lawcase', '民事案例分析方法', 'Method of Civil Case Analysis', ['law_damages', 'law_inherit', 'law_security']],
    ],
  },
  {
    id: 'criminal_law', name: '刑法学', nameEn: 'Criminal Law',
    disciplines: ['0301'], prereqCourses: ['jurisprudence'], tag: '法学',
    nodes: [
      ['law_crime_def', '犯罪概念与构成要件', 'Concept of Crime and Elements', ['law_liability']],
      ['law_legality', '罪刑法定原则', 'Principle of Legality', ['law_crime_def']],
      ['law_causation', '因果关系与客观归责', 'Causation and Objective Imputation', ['law_crime_def']],
      ['law_intent', '故意、过失与认识错误', 'Intent, Negligence and Mistake', ['law_crime_def']],
      ['law_selfdefense', '正当防卫与紧急避险', 'Self-Defense and Necessity', ['law_intent']],
      ['law_attempt', '犯罪未遂、中止与预备', 'Attempt, Desistance and Preparation', ['law_causation']],
      ['law_joint_crime', '共同犯罪', 'Joint Crime', ['law_attempt']],
      ['law_penalty', '刑罚种类与量刑制度', 'Types of Penalty and Sentencing', ['law_crime_def']],
      ['law_penalty_exec', '缓刑、减刑与假释', 'Probation, Commutation and Parole', ['law_penalty']],
      ['law_crime_types', '刑法分则体系', 'Structure of the Specific Part', ['law_penalty']],
      ['law_crime_person', '侵犯人身权利犯罪', 'Crimes Against the Person', ['law_crime_types']],
      ['law_crime_property', '侵犯财产犯罪', 'Property Crimes', ['law_crime_types']],
      ['law_crime_corrupt', '职务犯罪与贪污贿赂', 'Official and Corruption Crimes', ['law_crime_types']],
      ['law_cybercrime', '网络犯罪与新型犯罪', 'Cybercrime and Emerging Offences', ['law_crime_types']],
    ],
  },
  {
    id: 'procedural_law', name: '诉讼法学', nameEn: 'Procedural Law',
    disciplines: ['0301'], prereqCourses: ['civil_law', 'criminal_law'], tag: '法学',
    nodes: [
      ['law_proc_civil', '民事诉讼程序', 'Civil Procedure', ['law_civil_lawcase']],
      ['law_proc_criminal', '刑事诉讼程序', 'Criminal Procedure', ['law_crime_def']],
      ['law_proc_admin', '行政诉讼程序', 'Administrative Litigation', ['law_proc_civil']],
      ['law_jurisdiction', '管辖制度', 'Jurisdiction', ['law_proc_civil']],
      ['law_evidence', '证据规则与证明标准', 'Rules of Evidence and Standards of Proof', ['law_proc_civil']],
      ['law_burden_proof', '举证责任与证明责任', 'Burden of Proof', ['law_evidence']],
      ['law_trial', '审判制度与审级', 'Trial System and Instance Levels', ['law_proc_civil']],
      ['law_defense', '辩护与代理制度', 'Defence and Representation', ['law_proc_criminal']],
      ['law_compulsory', '强制措施', 'Compulsory Measures', ['law_proc_criminal']],
      ['law_appeal', '上诉、抗诉与再审', 'Appeal, Protest and Retrial', ['law_trial']],
      ['law_enforce', '执行程序与强制执行', 'Enforcement Proceedings', ['law_trial']],
      ['law_arbitration', '仲裁与替代性纠纷解决', 'Arbitration and ADR', ['law_proc_civil']],
      ['law_mediation', '调解制度', 'Mediation', ['law_arbitration']],
      ['law_proc_case', '程序法案例分析', 'Procedural Case Analysis', ['law_appeal', 'law_enforce', 'law_arbitration']],
    ],
  },
  {
    id: 'political_science', name: '政治学原理', nameEn: 'Principles of Political Science',
    disciplines: ['0302'], prereqCourses: [], tag: '政治学',
    nodes: [
      ['pol_politics', '政治与政治学的基本问题', 'Basic Questions of Politics', ['议论文与论述类文本写作']],
      ['pol_power', '权力、权威与合法性', 'Power, Authority and Legitimacy', ['pol_politics']],
      ['pol_state', '国家与主权', 'State and Sovereignty', ['pol_power']],
      ['pol_regime', '政体与政府形式', 'Regimes and Forms of Government', ['pol_state']],
      ['pol_democracy', '民主理论与民主化', 'Democratic Theory and Democratization', ['pol_regime']],
      ['pol_party', '政党与政党制度', 'Parties and Party Systems', ['pol_democracy']],
      ['pol_election', '选举与政治参与', 'Elections and Political Participation', ['pol_party']],
      ['pol_ideology', '意识形态与政治文化', 'Ideology and Political Culture', ['pol_politics']],
      ['pol_interest', '利益集团与社会运动', 'Interest Groups and Social Movements', ['pol_election']],
      ['pol_public_admin', '公共行政与官僚制', 'Public Administration and Bureaucracy', ['pol_state']],
      ['pol_intl', '国际政治与外交', 'International Politics and Diplomacy', ['pol_state']],
      ['pol_analysis', '政治分析框架', 'Frameworks of Political Analysis', ['pol_ideology', 'pol_public_admin']],
    ],
  },
  {
    id: 'sociology', name: '社会学概论', nameEn: 'Introduction to Sociology',
    disciplines: ['0303'], prereqCourses: [], tag: '社会学',
    nodes: [
      ['soc_society', '社会与社会结构', 'Society and Social Structure', ['现代文阅读与文本分析']],
      ['soc_culture', '文化与社会化', 'Culture and Socialization', ['soc_society']],
      ['soc_action', '社会互动与社会角色', 'Social Interaction and Roles', ['soc_culture']],
      ['soc_group', '群体与组织', 'Groups and Organizations', ['soc_action']],
      ['soc_stratify', '社会分层与阶级', 'Social Stratification and Class', ['soc_society']],
      ['soc_mobility', '社会流动', 'Social Mobility', ['soc_stratify']],
      ['soc_norm', '社会规范与越轨', 'Norms and Deviance', ['soc_action']],
      ['soc_control', '社会控制与失范', 'Social Control and Anomie', ['soc_norm']],
      ['soc_family', '家庭与亲属制度', 'Family and Kinship', ['soc_group']],
      ['soc_urban', '城市与社区', 'City and Community', ['soc_group']],
      ['soc_population', '人口与社会变迁', 'Population and Social Change', ['soc_stratify']],
      ['soc_network', '社会网络与社会资本', 'Social Networks and Social Capital', ['soc_action']],
      ['soc_gender', '性别与社会', 'Gender and Society', ['soc_stratify']],
      ['soc_method', '社会研究方法入门', 'Introduction to Social Research Methods', ['soc_population', 'soc_network']],
    ],
  },
  {
    id: 'ethnology', name: '民族学概论', nameEn: 'Introduction to Ethnology',
    disciplines: ['0304'], prereqCourses: ['sociology'], tag: '民族学',
    nodes: [
      ['ethn_culture', '文化与民族', 'Culture and Ethnicity', ['soc_culture']],
      ['ethn_ethnic', '族群与民族识别', 'Ethnic Groups and Identification', ['ethn_culture']],
      ['ethn_kinship', '亲属制度与继嗣', 'Kinship and Descent', ['ethn_culture']],
      ['ethn_language', '语言与族群关系', 'Language and Ethnic Relations', ['ethn_ethnic']],
      ['ethn_economy', '生计方式与经济类型', 'Subsistence and Economic Types', ['ethn_culture']],
      ['ethn_ritual', '宗教与仪式', 'Religion and Ritual', ['ethn_culture']],
      ['ethn_custom', '民俗与传统知识', 'Folklore and Traditional Knowledge', ['ethn_ritual']],
      ['ethn_fieldwork', '田野调查方法', 'Fieldwork Methods', ['ethn_culture']],
      ['ethn_relation', '民族关系与民族政策', 'Ethnic Relations and Policy', ['ethn_ethnic']],
      ['ethn_migration', '族群迁徙与涵化', 'Migration and Acculturation', ['ethn_relation']],
      ['ethn_china', '中华民族多元一体', 'Pluralistic Unity of the Chinese Nation', ['ethn_relation', 'ethn_custom']],
      ['ethn_global', '全球化与族群认同', 'Globalization and Ethnic Identity', ['ethn_migration']],
    ],
  },
  {
    id: 'marxism_basic', name: '马克思主义基本原理', nameEn: 'Basic Principles of Marxism',
    disciplines: ['0305'], prereqCourses: ['political_science'], tag: '马克思主义理论',
    nodes: [
      ['marx_materialism', '物质与意识', 'Matter and Consciousness', ['政治与政治学的基本问题']],
      ['marx_dialectics', '唯物辩证法与矛盾规律', 'Dialectics and the Law of Contradiction', ['marx_materialism']],
      ['marx_epistemology', '实践与认识', 'Practice and Cognition', ['marx_dialectics']],
      ['marx_history', '唯物史观与社会规律', 'Historical Materialism and Social Laws', ['marx_materialism']],
      ['marx_society', '社会形态与生产关系', 'Social Formations and Relations of Production', ['marx_history']],
      ['marx_capital', '商品、货币与资本', 'Commodity, Money and Capital', ['marx_society']],
      ['marx_surplus', '剩余价值与资本积累', 'Surplus Value and Capital Accumulation', ['marx_capital']],
      ['marx_crisis', '资本主义矛盾与危机', 'Contradictions and Crises of Capitalism', ['marx_surplus']],
      ['marx_class', '阶级、国家与革命', 'Class, State and Revolution', ['marx_history']],
      ['marx_socialism', '社会主义发展历程', 'Development of Socialism', ['marx_class']],
      ['marx_communism', '共产主义理想与人的发展', 'Communism and Human Development', ['marx_socialism']],
      ['marx_globalization', '全球化与当代资本主义', 'Globalization and Contemporary Capitalism', ['marx_crisis']],
    ],
  },
  {
    id: 'criminal_investigation', name: '侦查学', nameEn: 'Criminal Investigation',
    disciplines: ['0306'], prereqCourses: ['criminal_law', 'procedural_law'], tag: '公安学',
    nodes: [
      ['invst_principle', '侦查的基本原理与原则', 'Principles of Criminal Investigation', ['law_proc_criminal']],
      ['invst_case', '立案与案情分析', 'Case Filing and Case Analysis', ['invst_principle']],
      ['invst_scene', '现场勘查与现场分析', 'Crime Scene Examination and Analysis', ['invst_case']],
      ['invst_measure', '侦查措施与强制措施', 'Investigative and Compulsory Measures', ['invst_case']],
      ['invst_question', '询问与讯问', 'Interviewing and Interrogation', ['invst_measure']],
      ['invst_trace', '痕迹物证的发现与提取', 'Discovery and Collection of Trace Evidence', ['invst_scene']],
      ['invst_tech', '侦查技术与技术侦查', 'Forensic Techniques and Technical Surveillance', ['invst_trace']],
      ['invst_intel', '侦查情报与信息研判', 'Investigative Intelligence and Analysis', ['invst_tech']],
      ['invst_undercover', '秘密侦查与控制下交付', 'Covert Investigation and Controlled Delivery', ['invst_intel']],
      ['invst_econ', '经济犯罪侦查', 'Investigation of Economic Crimes', ['invst_intel']],
      ['invst_drug', '毒品犯罪侦查', 'Investigation of Drug Crimes', ['invst_intel']],
      ['invst_chain', '证据链与侦查终结', 'Chain of Evidence and Case Closure', ['invst_question', 'invst_econ', 'invst_drug', 'invst_undercover']],
    ],
  },

  // ──────────────────── 04 教育学 / 06 历史学 / 05 新闻传播 ────────────────────
  {
    id: 'pedagogy', name: '教育学原理', nameEn: 'Principles of Pedagogy',
    disciplines: ['0401'], prereqCourses: [], tag: '教育学',
    nodes: [
      ['edu_what', '教育的本质与功能', 'Nature and Functions of Education', ['议论文与论述类文本写作']],
      ['edu_purpose', '教育目的与培养目标', 'Educational Aims and Objectives', ['edu_what']],
      ['edu_system', '教育制度与学制', 'Educational System and School Structure', ['edu_purpose']],
      ['edu_curriculum', '课程理论与课程类型', 'Curriculum Theory and Types', ['edu_system']],
      ['edu_teaching', '教学过程与教学模式', 'Teaching Process and Models', ['edu_curriculum']],
      ['edu_teacher', '教师专业发展与师德', 'Teacher Development and Ethics', ['edu_teaching']],
      ['edu_student', '学生发展与因材施教', 'Student Development and Adaptation', ['edu_teaching']],
      ['edu_moral', '德育原理与班级管理', 'Moral Education and Class Management', ['edu_student']],
      ['edu_evaluation', '教育评价与考试制度', 'Educational Evaluation and Examinations', ['edu_teaching']],
      ['edu_equity', '教育公平与教育政策', 'Educational Equity and Policy', ['edu_system']],
      ['edu_society', '教育与社会发展', 'Education and Social Development', ['edu_what']],
      ['edu_reform', '教育改革与素质教育', 'Education Reform and Quality Education', ['edu_equity']],
      ['edu_lifelong', '终身教育与学习型社会', 'Lifelong Education and Learning Society', ['edu_reform']],
      ['edu_research', '教育研究的常用方法', 'Common Methods of Educational Research', ['edu_evaluation', 'edu_society']],
    ],
  },
  {
    id: 'educational_psychology', name: '教育心理学', nameEn: 'Educational Psychology',
    disciplines: ['0401'], prereqCourses: ['psychology', 'pedagogy'], tag: '教育学',
    nodes: [
      ['ep_learning', '学习理论与学习动机', 'Learning Theories and Motivation', ['学习与条件反射']],
      ['ep_development', '认知发展与关键期', 'Cognitive Development and Critical Periods', ['儿童心理发展阶段']],
      ['ep_memory', '记忆规律与学习策略', 'Memory and Learning Strategies', ['记忆与思维']],
      ['ep_transfer', '学习迁移与问题解决', 'Transfer of Learning and Problem Solving', ['ep_learning']],
      ['ep_individual', '个体差异与智力理论', 'Individual Differences and Intelligence', ['人格与个体差异']],
      ['ep_emotion', '情绪与学习', 'Emotion and Learning', ['ep_learning']],
      ['ep_self', '自我效能与归因', 'Self-Efficacy and Attribution', ['ep_emotion']],
      ['ep_special', '特殊需要与学习障碍', 'Special Needs and Learning Disabilities', ['ep_individual']],
      ['ep_classroom', '课堂管理与师生互动', 'Classroom Management and Interaction', ['ep_learning']],
      ['ep_assessment', '教育测量与学业评价', 'Educational Measurement and Assessment', ['ep_individual']],
      ['ep_creativity', '创造力与发散思维', 'Creativity and Divergent Thinking', ['ep_transfer']],
      ['ep_peer', '同伴关系与社会性发展', 'Peer Relations and Social Development', ['ep_development']],
      ['ep_anxiety', '考试焦虑与心理辅导', 'Test Anxiety and Counselling', ['ep_emotion']],
      ['ep_design', '教学设计的基本流程', 'Basic Process of Instructional Design', ['ep_classroom', 'ep_assessment']],
    ],
  },
  {
    id: 'curriculum_theory', name: '课程与教学论', nameEn: 'Curriculum and Instruction',
    disciplines: ['0401'], prereqCourses: ['pedagogy'], tag: '教育学',
    nodes: [
      ['cur_concept', '课程概念与课程理论', 'Curriculum Concepts and Theories', ['教育的本质与功能']],
      ['cur_standard', '课程标准与教材', 'Curriculum Standards and Textbooks', ['cur_concept']],
      ['cur_design', '课程设计与开发', 'Curriculum Design and Development', ['cur_standard']],
      ['cur_integrate', '课程整合与跨学科', 'Curriculum Integration', ['cur_design']],
      ['cur_resource', '课程资源与校本课程', 'Curriculum Resources and School-Based Courses', ['cur_design']],
      ['cur_objective', '教学目标与核心素养', 'Teaching Objectives and Key Competencies', ['cur_concept']],
      ['cur_method', '教学方法与教学策略', 'Teaching Methods and Strategies', ['cur_objective']],
      ['cur_activity', '教学活动与课堂组织', 'Teaching Activities and Classroom Organization', ['cur_method']],
      ['cur_technology', '信息技术与教学融合', 'ICT Integration in Teaching', ['cur_activity']],
      ['cur_subject', '学科教学的特点', 'Characteristics of Subject Teaching', ['cur_activity']],
      ['cur_impl', '课程实施与教学反思', 'Curriculum Implementation and Reflection', ['cur_technology', 'cur_subject']],
      ['cur_eval', '课程评价与教学改进', 'Curriculum Evaluation and Improvement', ['cur_impl']],
    ],
  },
  {
    id: 'education_history', name: '中外教育史', nameEn: 'History of Chinese and Foreign Education',
    disciplines: ['0401'], prereqCourses: ['pedagogy'], tag: '教育学',
    nodes: [
      ['ehist_cn_ancient', '中国古代的官学与私学', 'Official and Private Schools in Ancient China', ['古代文化常识']],
      ['ehist_cn_classic', '科举制度与书院', 'Imperial Examinations and Academies', ['ehist_cn_ancient']],
      ['ehist_cn_modern', '中国近现代教育变革', 'Modern Educational Reform in China', ['ehist_cn_classic']],
      ['ehist_cn_contemporary', '当代中国教育发展', 'Contemporary Chinese Education', ['ehist_cn_modern']],
      ['ehist_west_ancient', '古希腊罗马的教育', 'Education in Ancient Greece and Rome', ['文学史脉络概览']],
      ['ehist_west_medieval', '中世纪大学与经院教育', 'Medieval Universities and Scholastic Education', ['ehist_west_ancient']],
      ['ehist_west_modern', '近代西方教育思想', 'Modern Western Educational Thought', ['ehist_west_medieval']],
      ['ehist_thinkers_cn', '中国教育家思想', 'Chinese Educational Thinkers', ['ehist_cn_ancient']],
      ['ehist_thinkers_west', '西方教育家思想', 'Western Educational Thinkers', ['ehist_west_modern']],
      ['ehist_system', '现代学校教育制度的形成', 'Formation of Modern School Systems', ['ehist_west_modern']],
      ['ehist_compare', '中外教育传统比较', 'Comparative Educational Traditions', ['ehist_cn_contemporary', 'ehist_thinkers_west']],
      ['ehist_lesson', '教育史的经验与启示', 'Lessons from Educational History', ['ehist_compare']],
    ],
  },
  {
    id: 'sports_science', name: '运动生理学', nameEn: 'Exercise Physiology',
    disciplines: ['0402'], prereqCourses: [], tag: '体育学',
    nodes: [
      ['spo_body', '运动与人体机能', 'Exercise and Human Function', ['生物的基本特征']],
      ['spo_energy', '运动能量代谢', 'Energy Metabolism in Exercise', ['spo_body']],
      ['spo_muscle', '肌肉收缩与肌纤维类型', 'Muscle Contraction and Fibre Types', ['spo_body']],
      ['spo_nerve', '神经控制与运动技能形成', 'Neural Control and Motor Skill Acquisition', ['spo_body']],
      ['spo_cardio', '运动与心血管系统', 'Exercise and the Cardiovascular System', ['spo_body']],
      ['spo_respire', '运动与呼吸系统', 'Exercise and the Respiratory System', ['spo_body']],
      ['spo_endocrine', '运动与内分泌调节', 'Exercise and Endocrine Regulation', ['spo_body']],
      ['spo_fatigue', '运动性疲劳与恢复', 'Exercise-Induced Fatigue and Recovery', ['spo_energy', 'spo_cardio']],
      ['spo_physique', '身体素质与体能训练', 'Physical Fitness and Conditioning', ['spo_muscle']],
      ['spo_altitude', '高原与特殊环境运动', 'Exercise at Altitude and in Extreme Environments', ['spo_respire']],
      ['spo_health', '运动与健康促进', 'Exercise and Health Promotion', ['spo_fatigue']],
      ['spo_test', '运动能力测试与评价', 'Testing and Evaluation of Athletic Ability', ['spo_physique']],
    ],
  },
  {
    id: 'chinese_history', name: '中国古代史', nameEn: 'Ancient Chinese History',
    disciplines: ['0601'], prereqCourses: [], tag: '历史学',
    nodes: [
      ['chn_prehistory', '史前与早期文明', 'Prehistory and Early Civilisation', ['古代文化常识']],
      ['chn_xia_shang', '夏商与青铜文明', 'Xia-Shang and Bronze Civilisation', ['chn_prehistory']],
      ['chn_zhou', '西周与春秋战国', 'Western Zhou and the Spring-Autumn/Warring-States', ['chn_xia_shang']],
      ['chn_qin_han', '秦汉帝国与大一统', 'Qin-Han Empire and Unification', ['chn_zhou']],
      ['chn_wei_jin', '魏晋南北朝与民族融合', 'Wei-Jin and North-South Divisions', ['chn_qin_han']],
      ['chn_sui_tang', '隋唐盛世与制度文明', 'Sui-Tang Prosperity and Institutions', ['chn_wei_jin']],
      ['chn_song', '宋辽金西夏与宋代理学', 'Song-Liao-Jin-Xixia and Neo-Confucianism', ['chn_sui_tang']],
      ['chn_yuan', '元朝与中外交流', 'Yuan Dynasty and Cross-Cultural Exchange', ['chn_song']],
      ['chn_ming', '明代政治与社会经济', 'Ming Politics, Society and Economy', ['chn_yuan']],
      ['chn_qing', '清代前期与疆域奠定', 'Early Qing and Territorial Consolidation', ['chn_ming']],
      ['chn_late_qing', '晚清变局与近代化', 'Late Qing Crises and Modernisation', ['chn_qing']],
      ['chn_republic', '民国时期与救亡图存', 'Republican Era and National Salvation', ['chn_late_qing']],
      ['chn_institution', '中国古代的制度演变', 'Evolution of Ancient Chinese Institutions', ['chn_qin_han', 'chn_sui_tang']],
      ['chn_economy', '古代经济与赋税制度', 'Ancient Economy and Taxation', ['chn_song', 'chn_ming']],
    ],
  },
  {
    id: 'world_history', name: '世界近现代史', nameEn: 'Modern and Contemporary World History',
    disciplines: ['0601'], prereqCourses: [], tag: '历史学',
    nodes: [
      ['wld_renaissance', '文艺复兴与大航海', 'Renaissance and the Age of Discovery', ['文学史脉络概览']],
      ['wld_reformation', '宗教改革与民族国家', 'Reformation and Nation-States', ['wld_renaissance']],
      ['wld_england', '英国革命与立宪', 'English Revolution and Constitutionalism', ['wld_reformation']],
      ['wld_enlightenment', '启蒙运动与思想解放', 'Enlightenment and Intellectual Emancipation', ['wld_reformation']],
      ['wld_atlantic', '美国独立与法国大革命', 'American Independence and the French Revolution', ['wld_enlightenment']],
      ['wld_industry', '工业革命与工业化', 'Industrial Revolution and Industrialisation', ['wld_england']],
      ['wld_nation', '民族主义与统一运动', 'Nationalism and Unification Movements', ['wld_atlantic']],
      ['wld_imperialism', '殖民扩张与帝国主义', 'Colonial Expansion and Imperialism', ['wld_industry']],
      ['wld_ww1', '第一次世界大战与凡尔赛体系', 'World War I and the Versailles System', ['wld_imperialism']],
      ['wld_russia', '俄国革命与苏联模式', 'Russian Revolution and the Soviet Model', ['wld_ww1']],
      ['wld_ww2', '第二次世界大战与战后秩序', 'World War II and the Postwar Order', ['wld_ww1', 'wld_russia']],
      ['wld_cold_war', '冷战与两极格局', 'Cold War and Bipolarity', ['wld_ww2']],
      ['wld_decolonisation', '亚非拉民族解放运动', 'Decolonisation in Asia, Africa and Latin America', ['wld_ww2']],
      ['wld_global', '全球化与现当代世界', 'Globalisation and the Contemporary World', ['wld_cold_war', 'wld_decolonisation']],
    ],
  },
  {
    id: 'historiography', name: '史学概论', nameEn: 'Introduction to Historiography',
    disciplines: ['0601'], prereqCourses: [], tag: '历史学',
    nodes: [
      ['his_what', '历史与史学', 'History and Historiography', ['文学史脉络概览']],
      ['his_material', '史料类型与史料学', 'Types of Historical Sources', ['his_what']],
      ['his_criticism', '史料辨伪与考证', 'Source Criticism and Textual Verification', ['his_material']],
      ['his_method', '历史研究的基本方法', 'Basic Methods of Historical Research', ['his_criticism']],
      ['his_view', '历史观与史观流派', 'Historical Perspectives and Schools', ['his_what']],
      ['his_narrative', '历史叙述与史学文体', 'Historical Narrative and Genres', ['his_view']],
      ['his_chronology', '年代学与历史分期', 'Chronology and Periodisation', ['his_material']],
      ['his_geography', '历史地理与空间', 'Historical Geography and Space', ['his_material']],
      ['his_oral', '口述史与田野调查', 'Oral History and Fieldwork', ['his_method']],
      ['his_digital', '数字人文与史料数据库', 'Digital Humanities and Source Databases', ['his_method']],
      ['his_tradition_cn', '中国史学传统', 'Chinese Historiographical Tradition', ['his_view']],
      ['his_tradition_west', '西方史学传统', 'Western Historiographical Tradition', ['his_view']],
    ],
  },
  {
    id: 'journalism', name: '新闻传播学概论', nameEn: 'Introduction to Journalism and Communication',
    disciplines: ['0503'], prereqCourses: [], tag: '新闻传播',
    nodes: [
      ['jou_concept', '新闻与传播的基本概念', 'Basic Concepts of Journalism and Communication', ['现代文阅读与文本分析']],
      ['jou_news_value', '新闻价值与新闻选择', 'News Values and News Selection', ['jou_concept']],
      ['jou_interview', '新闻采访与提问', 'News Interviewing and Questioning', ['jou_news_value']],
      ['jou_writing', '新闻写作与消息文体', 'News Writing and the News Report', ['jou_interview']],
      ['jou_editing', '新闻编辑与版面设计', 'News Editing and Layout', ['jou_writing']],
      ['jou_comment', '新闻评论与舆论引导', 'Editorials and Opinion Guidance', ['jou_writing']],
      ['jou_photo', '新闻摄影与视觉报道', 'Photojournalism and Visual Reporting', ['jou_writing']],
      ['jou_media_types', '媒介类型与媒介融合', 'Media Types and Convergence', ['jou_concept']],
      ['jou_communication', '传播过程与传播效果', 'Communication Process and Effects', ['jou_media_types']],
      ['jou_audience', '受众研究与使用满足', 'Audience Research and Uses and Gratifications', ['jou_communication']],
      ['jou_public_opinion', '舆论学与舆情分析', 'Public Opinion and Sentiment Analysis', ['jou_comment', 'jou_audience']],
      ['jou_ethics', '新闻伦理与职业道德', 'Journalistic Ethics', ['jou_concept']],
      ['jou_law', '新闻法规与名誉权', 'Media Law and Reputation Rights', ['jou_ethics']],
      ['jou_new_media', '新媒体与平台传播', 'New Media and Platform Communication', ['jou_media_types']],
    ],
  },

  // ────────────────────────────── 12 管理学 ──────────────────────────────
  {
    id: 'management_principles', name: '管理学原理', nameEn: 'Principles of Management',
    disciplines: ['1201'], prereqCourses: [], tag: '管理学',
    nodes: [
      ['mgmt_what', '管理的本质与职能', 'Nature and Functions of Management', ['议论文与论述类文本写作']],
      ['mgmt_schools', '管理思想与理论流派', 'Schools of Management Thought', ['mgmt_what']],
      ['mgmt_planning', '计划与目标体系', 'Planning and Objectives', ['mgmt_what']],
      ['mgmt_decision', '决策方法与有限理性', 'Decision Making and Bounded Rationality', ['mgmt_planning']],
      ['mgmt_organizing', '组织设计与组织结构', 'Organisation Design and Structure', ['mgmt_what']],
      ['mgmt_authority', '权责分配与授权', 'Authority, Responsibility and Delegation', ['mgmt_organizing']],
      ['mgmt_team', '团队建设与群体行为', 'Team Building and Group Behaviour', ['mgmt_organizing']],
      ['mgmt_leadership', '领导理论与领导力', 'Leadership Theories', ['mgmt_authority']],
      ['mgmt_motivation', '激励理论与需求层次', 'Motivation Theories and Hierarchy of Needs', ['mgmt_team']],
      ['mgmt_communication', '管理沟通与冲突', 'Managerial Communication and Conflict', ['mgmt_leadership', 'mgmt_motivation']],
      ['mgmt_control', '控制职能与控制方法', 'Controlling Function and Methods', ['mgmt_planning']],
      ['mgmt_performance', '绩效管理与目标管理', 'Performance Management and MBO', ['mgmt_control', 'mgmt_motivation']],
      ['mgmt_culture', '组织文化与企业伦理', 'Organisational Culture and Business Ethics', ['mgmt_organizing']],
      ['mgmt_social_responsibility', '企业社会责任与可持续', 'Corporate Social Responsibility', ['mgmt_culture']],
      ['mgmt_cross_culture', '跨文化管理', 'Cross-Cultural Management', ['mgmt_culture']],
      ['mgmt_change', '组织变革与创新', 'Organisational Change and Innovation', ['mgmt_leadership', 'mgmt_culture', 'mgmt_team']],
    ],
  },
  {
    id: 'operations_research', name: '运筹学', nameEn: 'Operations Research',
    disciplines: ['1201'], prereqCourses: ['math_linear_algebra'], tag: '管理科学与工程',
    nodes: [
      ['or_modeling', '运筹学模型与建模步骤', 'OR Models and Modelling Process', ['矩阵及其运算']],
      ['or_lp', '线性规划与建模', 'Linear Programming and Modelling', ['or_modeling']],
      ['or_simplex', '单纯形法与对偶', 'Simplex Method and Duality', ['or_lp']],
      ['or_integer', '整数规划与分支定界', 'Integer Programming and Branch and Bound', ['or_lp']],
      ['or_transport', '运输与指派问题', 'Transportation and Assignment Problems', ['or_lp']],
      ['or_network', '网络优化与最大流', 'Network Optimisation and Max Flow', ['or_integer']],
      ['or_project', '项目网络与关键路线法', 'Project Networks and CPM', ['or_network']],
      ['or_inventory', '库存论与经济订货批量', 'Inventory Theory and EOQ', ['or_modeling']],
      ['or_queueing', '排队论与服务系统', 'Queueing Theory and Service Systems', ['数学期望与方差']],
      ['or_decision', '决策分析与效用理论', 'Decision Analysis and Utility Theory', ['or_modeling']],
      ['or_game', '对策论与博弈', 'Game Theory', ['or_decision']],
      ['or_simulation', '系统仿真与蒙特卡洛', 'System Simulation and Monte Carlo', ['or_queueing']],
      ['or_forecast', '需求预测方法', 'Demand Forecasting Methods', ['or_inventory']],
      ['or_application', '运筹学的企业应用案例', 'OR Applications in Industry', ['or_project', 'or_forecast', 'or_simulation']],
    ],
  },
  {
    id: 'management_information_systems', name: '管理信息系统', nameEn: 'Management Information Systems',
    disciplines: ['1201'], prereqCourses: ['cs_database'], tag: '管理科学与工程',
    nodes: [
      ['mis_what', '信息系统与管理决策', 'Information Systems and Managerial Decisions', ['关系模型与关系代数']],
      ['mis_org', '组织中的信息系统', 'Information Systems in Organisations', ['mis_what']],
      ['mis_arch', '信息系统架构与技术栈', 'System Architecture and Technology Stack', ['mis_org']],
      ['mis_data', '数据管理与数据资源规划', 'Data Management and Data Resource Planning', ['mis_arch']],
      ['mis_process', '业务流程与流程再造', 'Business Processes and BPR', ['mis_org']],
      ['mis_erp', '企业资源计划 ERP', 'Enterprise Resource Planning', ['mis_process']],
      ['mis_crm', '客户关系管理 CRM', 'Customer Relationship Management', ['mis_process']],
      ['mis_scm', '供应链信息系统', 'Supply Chain Information Systems', ['mis_erp']],
      ['mis_bi', '商业智能与数据仓库', 'Business Intelligence and Data Warehousing', ['mis_data']],
      ['mis_dss', '决策支持系统', 'Decision Support Systems', ['mis_bi']],
      ['mis_dev', '系统开发与实施方法', 'System Development and Implementation', ['mis_arch']],
      ['mis_governance', 'IT 治理与信息安全', 'IT Governance and Information Security', ['mis_dev']],
    ],
  },
  {
    id: 'accounting', name: '会计学', nameEn: 'Accounting',
    disciplines: ['1202'], prereqCourses: ['management_principles'], tag: '工商管理',
    nodes: [
      ['acc_what', '会计的目标与信息质量', 'Objectives and Information Quality of Accounting', ['管理的本质与职能']],
      ['acc_element', '会计要素与会计等式', 'Accounting Elements and the Accounting Equation', ['acc_what']],
      ['acc_account', '会计科目与账户', 'Accounts and Ledgers', ['acc_element']],
      ['acc_entry', '借贷记账法与分录', 'Double-Entry Bookkeeping and Journal Entries', ['acc_account']],
      ['acc_voucher', '凭证与账簿', 'Vouchers and Books of Account', ['acc_entry']],
      ['acc_adjust', '期末调整与权责发生制', 'Adjusting Entries and Accrual Basis', ['acc_voucher']],
      ['acc_statement', '财务报表的编制', 'Preparation of Financial Statements', ['acc_adjust']],
      ['acc_balance', '资产负债表', 'Balance Sheet', ['acc_statement']],
      ['acc_income', '利润表与收入费用', 'Income Statement and Revenue and Expenses', ['acc_statement']],
      ['acc_cashflow', '现金流量表', 'Statement of Cash Flows', ['acc_statement']],
      ['acc_ratio', '财务比率与报表分析', 'Financial Ratios and Statement Analysis', ['acc_balance', 'acc_income']],
      ['acc_cost', '成本核算与成本性态', 'Cost Accounting and Cost Behaviour', ['acc_statement']],
      ['acc_managerial', '管理会计与预算控制', 'Management Accounting and Budgetary Control', ['acc_cost']],
      ['acc_standard', '会计准则与信息披露', 'Accounting Standards and Disclosure', ['acc_statement']],
      ['acc_audit', '审计基础与内部控制', 'Auditing and Internal Control', ['acc_standard']],
      ['acc_tax', '税务会计与纳税申报', 'Tax Accounting and Filing', ['acc_standard']],
    ],
  },
  {
    id: 'corporate_finance', name: '财务管理', nameEn: 'Corporate Finance',
    disciplines: ['1202'], prereqCourses: ['accounting'], tag: '工商管理',
    nodes: [
      ['cf_what', '财务管理的目标与环境', 'Goals and Environment of Financial Management', ['财务比率与报表分析']],
      ['cf_value', '货币时间价值', 'Time Value of Money', ['cf_what']],
      ['cf_valuation', '证券与项目估值', 'Valuation of Securities and Projects', ['cf_value']],
      ['cf_risk_return', '风险与收益的权衡', 'Risk and Return Trade-off', ['cf_value', '数学期望与方差']],
      ['cf_budget', '资本预算与投资决策', 'Capital Budgeting and Investment Decisions', ['cf_valuation', 'cf_risk_return']],
      ['cf_capital_cost', '资本成本与资本结构', 'Cost of Capital and Capital Structure', ['cf_risk_return']],
      ['cf_leverage', '经营杠杆与财务杠杆', 'Operating and Financial Leverage', ['cf_capital_cost']],
      ['cf_dividend', '股利政策与分配', 'Dividend Policy and Distribution', ['cf_capital_cost']],
      ['cf_working_capital', '营运资金管理', 'Working Capital Management', ['cf_what']],
      ['cf_budget_plan', '全面预算管理', 'Comprehensive Budgeting', ['cf_working_capital']],
      ['cf_hedging', '融资工具与衍生品对冲', 'Financing Instruments and Hedging', ['cf_capital_cost']],
      ['cf_ma', '企业并购与重组', 'Mergers, Acquisitions and Restructuring', ['cf_budget']],
      ['cf_international', '国际财务管理', 'International Financial Management', ['cf_leverage']],
      ['cf_case', '财务决策案例分析', 'Case Analysis in Financial Decisions', ['cf_budget_plan', 'cf_ma', 'cf_international']],
    ],
  },
  {
    id: 'marketing', name: '市场营销学', nameEn: 'Marketing',
    disciplines: ['1202'], prereqCourses: ['microeconomics', 'management_principles'], tag: '市场营销',
    nodes: [
      ['mkt_concept', '市场营销与顾客价值', 'Marketing and Customer Value', ['需求、供给与市场均衡']],
      ['mkt_environment', '市场环境与营销调研', 'Market Environment and Research', ['mkt_concept']],
      ['mkt_consumer', '消费者行为与购买决策', 'Consumer Behaviour and Buying Decisions', ['mkt_concept']],
      ['mkt_segmentation', '市场细分与目标市场', 'Segmentation and Target Markets', ['mkt_consumer']],
      ['mkt_positioning', '市场定位与竞争战略', 'Positioning and Competitive Strategy', ['mkt_segmentation']],
      ['mkt_product', '产品策略与生命周期', 'Product Strategy and Life Cycle', ['mkt_positioning']],
      ['mkt_price', '定价策略与价格弹性', 'Pricing Strategy and Elasticity', ['mkt_positioning']],
      ['mkt_channel', '渠道策略与分销网络', 'Channel Strategy and Distribution', ['mkt_positioning']],
      ['mkt_promotion', '促销组合与整合传播', 'Promotion Mix and Integrated Communication', ['mkt_positioning']],
      ['mkt_brand', '品牌管理与品牌资产', 'Brand Management and Brand Equity', ['mkt_product']],
      ['mkt_digital', '数字营销与社交媒体', 'Digital Marketing and Social Media', ['mkt_promotion']],
      ['mkt_relation', '客户关系与顾客忠诚', 'Customer Relationships and Loyalty', ['mkt_brand']],
      ['mkt_analysis', '营销数据分析与效果评估', 'Marketing Analytics and Effectiveness', ['mkt_environment', 'mkt_digital']],
      ['mkt_case', '营销策划案例分析', 'Case Analysis in Marketing Planning', ['mkt_analysis', 'mkt_relation']],
    ],
  },
  {
    id: 'human_resources', name: '人力资源管理', nameEn: 'Human Resource Management',
    disciplines: ['1202'], prereqCourses: ['management_principles'], tag: '人力资源管理',
    nodes: [
      ['hr_concept', '人力资源管理的职能', 'Functions of Human Resource Management', ['团队建设与群体行为']],
      ['hr_planning', '人力资源规划与工作分析', 'HR Planning and Job Analysis', ['hr_concept']],
      ['hr_recruit', '招聘与甄选', 'Recruitment and Selection', ['hr_planning']],
      ['hr_socialize', '入职引导与人员配置', 'Onboarding and Placement', ['hr_recruit']],
      ['hr_training', '培训与职业发展', 'Training and Development', ['hr_socialize']],
      ['hr_performance', '绩效考核与评价方法', 'Performance Appraisal Methods', ['hr_training']],
      ['hr_compensation', '薪酬设计与激励', 'Compensation Design and Incentives', ['hr_performance']],
      ['hr_benefit', '福利与劳动关系', 'Benefits and Labour Relations', ['hr_compensation']],
      ['hr_labor_law', '劳动法与用工合规', 'Labour Law and Compliance', ['hr_concept']],
      ['hr_career', '职业生涯管理与继任', 'Career Management and Succession', ['hr_training']],
      ['hr_metrics', '人力资源数据分析', 'HR Analytics', ['hr_performance', 'hr_labor_law']],
      ['hr_culture', '组织文化与员工敬业度', 'Culture and Employee Engagement', ['hr_benefit', 'hr_career']],
    ],
  },
  {
    id: 'strategic_management', name: '战略管理', nameEn: 'Strategic Management',
    disciplines: ['1202'], prereqCourses: ['management_principles', 'accounting'], tag: '工商管理',
    nodes: [
      ['sm_concept', '战略与战略管理层次', 'Strategy and Levels of Strategy', ['管理的本质与职能']],
      ['sm_env', '外部环境与产业分析', 'External Environment and Industry Analysis', ['sm_concept']],
      ['sm_resource', '内部资源与核心能力', 'Resources and Core Competencies', ['sm_concept']],
      ['sm_swot', '战略分析与 SWOT', 'Strategic Analysis and SWOT', ['sm_env', 'sm_resource']],
      ['sm_business', '业务层战略与竞争优势', 'Business-Level Strategy and Advantage', ['sm_swot']],
      ['sm_corporate', '公司层战略与多元化', 'Corporate Strategy and Diversification', ['sm_business']],
      ['sm_ma', '并购、联盟与战略合作', 'Mergers, Alliances and Partnerships', ['sm_corporate']],
      ['sm_global', '国际化战略', 'Internationalisation Strategy', ['sm_corporate']],
      ['sm_innovation', '创新与平台战略', 'Innovation and Platform Strategy', ['sm_business']],
      ['sm_impl', '战略实施与组织匹配', 'Strategy Implementation and Fit', ['sm_corporate']],
      ['sm_control', '战略控制与绩效评价', 'Strategic Control and Performance', ['sm_impl']],
      ['sm_case', '战略案例分析', 'Case Analysis in Strategy', ['sm_control', 'sm_global', 'sm_innovation']],
    ],
  },
  {
    id: 'agricultural_economics', name: '农业经济学', nameEn: 'Agricultural Economics',
    disciplines: ['1203'], prereqCourses: ['microeconomics'], tag: '农业经济管理',
    nodes: [
      ['agri_what', '农业经济的特点与地位', 'Characteristics and Role of Agricultural Economy', ['需求、供给与市场均衡']],
      ['agri_factor', '农业生产要素与土地制度', 'Agricultural Factors and Land Tenure', ['agri_what']],
      ['agri_produce', '农业生产与成本收益', 'Production, Cost and Returns', ['agri_factor']],
      ['agri_market', '农产品市场与价格形成', 'Agricultural Markets and Price Formation', ['agri_produce']],
      ['agri_trade', '农产品贸易与粮食安全', 'Agricultural Trade and Food Security', ['agri_market']],
      ['agri_policy', '农业政策与补贴', 'Agricultural Policy and Subsidies', ['agri_market']],
      ['agri_coop', '农业合作组织与经营主体', 'Cooperatives and Operating Entities', ['agri_factor']],
      ['agri_land', '土地流转与规模经营', 'Land Transfer and Scale Farming', ['agri_coop']],
      ['agri_finance', '农村金融与保险', 'Rural Finance and Insurance', ['agri_policy']],
      ['agri_green', '农业资源与绿色发展', 'Agricultural Resources and Green Development', ['agri_produce']],
      ['agri_poverty', '农村发展与减贫', 'Rural Development and Poverty Reduction', ['agri_finance']],
      ['agri_measure', '农业经济统计与调查', 'Agricultural Statistics and Surveys', ['agri_market', 'agri_poverty']],
    ],
  },
  {
    id: 'public_administration', name: '行政管理学', nameEn: 'Public Administration',
    disciplines: ['1204'], prereqCourses: ['management_principles', 'political_science'], tag: '公共管理',
    nodes: [
      ['pa_what', '行政管理与公共管理', 'Public Administration and Management', ['组织设计与组织结构']],
      ['pa_theory', '行政理论的流派', 'Schools of Administrative Theory', ['pa_what']],
      ['pa_function', '政府职能与行政权力', 'Government Functions and Administrative Power', ['pa_what']],
      ['pa_org', '行政组织与人事制度', 'Administrative Organisation and Civil Service', ['pa_function']],
      ['pa_budget', '公共预算与财政管理', 'Public Budgeting and Fiscal Management', ['pa_function']],
      ['pa_execution', '行政执行与绩效评估', 'Administrative Execution and Performance', ['pa_function']],
      ['pa_local', '地方政府与基层治理', 'Local Government and Grassroots Governance', ['pa_function']],
      ['pa_service', '公共服务与电子政务', 'Public Services and E-Government', ['pa_execution']],
      ['pa_ethics', '行政伦理与廉政建设', 'Administrative Ethics and Integrity', ['pa_execution']],
      ['pa_reform', '行政改革与治理现代化', 'Administrative Reform and Modern Governance', ['pa_service']],
      ['pa_law', '行政法与行政监督', 'Administrative Law and Oversight', ['pa_budget', 'pa_ethics']],
      ['pa_case', '行政管理案例分析', 'Case Analysis in Public Administration', ['pa_reform', 'pa_law', 'pa_local']],
    ],
  },
  {
    id: 'public_policy', name: '公共政策分析', nameEn: 'Public Policy Analysis',
    disciplines: ['1204'], prereqCourses: ['public_administration'], tag: '公共管理',
    nodes: [
      ['pp_what', '公共政策与政策系统', 'Public Policy and the Policy System', ['政府职能与行政权力']],
      ['pp_actors', '政策主体与利益相关者', 'Policy Actors and Stakeholders', ['pp_what']],
      ['pp_agenda', '政策议程与问题界定', 'Agenda Setting and Problem Definition', ['pp_actors']],
      ['pp_formulation', '政策方案与规划', 'Policy Formulation and Planning', ['pp_agenda']],
      ['pp_instrument', '政策工具与选择', 'Policy Instruments and Choice', ['pp_agenda']],
      ['pp_decision', '政策决策模型', 'Models of Policy Decision Making', ['pp_formulation']],
      ['pp_analysis', '政策分析方法', 'Methods of Policy Analysis', ['pp_formulation']],
      ['pp_implementation', '政策执行与偏差', 'Policy Implementation and Deviation', ['pp_decision']],
      ['pp_evaluation', '政策评估与绩效', 'Policy Evaluation and Performance', ['pp_implementation']],
      ['pp_change', '政策调整与终结', 'Policy Change and Termination', ['pp_evaluation']],
      ['pp_local', '地方政策与试点推广', 'Local Policy and Pilot Scaling', ['pp_evaluation']],
      ['pp_case', '公共政策案例分析', 'Case Analysis in Public Policy', ['pp_change', 'pp_local', 'pp_analysis']],
    ],
  },
  {
    id: 'information_organization', name: '信息组织与检索', nameEn: 'Information Organisation and Retrieval',
    disciplines: ['1205'], prereqCourses: ['management_information_systems'], tag: '图书情报',
    nodes: [
      ['io_what', '信息组织与知识组织', 'Information and Knowledge Organisation', ['数据管理与资源规划']],
      ['io_metadata', '元数据与描述标准', 'Metadata and Description Standards', ['io_what']],
      ['io_classification', '分类法与主题法', 'Classification and Subject Approaches', ['io_what']],
      ['io_vocab', '叙词表与本体', 'Thesauri and Ontologies', ['io_classification']],
      ['io_catalog', '文献编目与目录', 'Cataloguing and Catalogues', ['io_metadata']],
      ['io_index', '索引与标引技术', 'Indexing Techniques', ['io_classification']],
      ['io_retrieval', '信息检索原理', 'Principles of Information Retrieval', ['io_what']],
      ['io_query', '检索语言与检索式', 'Query Languages and Formulation', ['io_retrieval']],
      ['io_search', '检索系统与搜索引擎', 'Retrieval Systems and Search Engines', ['io_retrieval']],
      ['io_eval', '检索效果评价', 'Evaluation of Retrieval Effectiveness', ['io_search']],
      ['io_digital', '数字图书馆与资源库', 'Digital Libraries and Repositories', ['io_catalog']],
      ['io_service', '信息服务与知识服务', 'Information and Knowledge Services', ['io_eval', 'io_digital']],
    ],
  },
  {
    id: 'logistics', name: '物流与供应链管理', nameEn: 'Logistics and Supply Chain Management',
    disciplines: ['1206'], prereqCourses: ['operations_research', 'management_principles'], tag: '物流管理',
    nodes: [
      ['lg_what', '物流与物流系统', 'Logistics and Logistics Systems', ['库存论与经济订货批量']],
      ['lg_chain', '供应链与供应链管理', 'Supply Chain and Its Management', ['lg_what']],
      ['lg_demand', '需求预测与计划', 'Demand Forecasting and Planning', ['lg_what']],
      ['lg_inventory', '库存控制策略', 'Inventory Control Policies', ['库存论与经济订货批量']],
      ['lg_procurement', '采购与供应商管理', 'Procurement and Supplier Management', ['lg_chain']],
      ['lg_warehouse', '仓储与配送中心', 'Warehousing and Distribution Centres', ['lg_inventory']],
      ['lg_transport', '运输与配送网络', 'Transportation and Distribution Networks', ['lg_warehouse']],
      ['lg_distribution', '分销渠道与订单履行', 'Distribution Channels and Order Fulfilment', ['lg_chain', 'lg_demand']],
      ['lg_info', '物流信息系统', 'Logistics Information Systems', ['lg_warehouse']],
      ['lg_cost', '物流成本与服务水准', 'Logistics Cost and Service Level', ['lg_transport']],
      ['lg_risk', '供应链风险与韧性', 'Supply Chain Risk and Resilience', ['lg_chain']],
      ['lg_green', '绿色物流与逆向物流', 'Green and Reverse Logistics', ['lg_transport']],
      ['lg_case', '物流与供应链案例分析', 'Case Analysis in Logistics and Supply Chain', ['lg_cost', 'lg_risk', 'lg_distribution']],
    ],
  },
  {
    id: 'industrial_engineering', name: '工业工程基础', nameEn: 'Fundamentals of Industrial Engineering',
    disciplines: ['1207'], prereqCourses: ['operations_research', 'management_principles'], tag: '工业工程',
    nodes: [
      ['ie_what', '工业工程与生产率', 'Industrial Engineering and Productivity', ['运筹学模型与建模步骤']],
      ['ie_method', '方法研究与动作分析', 'Methods Study and Motion Analysis', ['ie_what']],
      ['ie_work', '作业测定与工时定额', 'Work Measurement and Time Standards', ['ie_method']],
      ['ie_layout', '设施规划与布局', 'Facility Planning and Layout', ['ie_what']],
      ['ie_line', '生产计划与控制', 'Production Planning and Control', ['ie_layout']],
      ['ie_lean', '精益生产与浪费消除', 'Lean Production and Waste Elimination', ['ie_line']],
      ['ie_quality', '质量管理与控制', 'Quality Management and Control', ['ie_line']],
      ['ie_spc', '过程能力与统计控制', 'Process Capability and Statistical Control', ['ie_quality']],
      ['ie_ergonomics', '人因工程与人机系统', 'Ergonomics and Human-Machine Systems', ['ie_what']],
      ['ie_material', '物流与物料搬运', 'Material Handling Systems', ['ie_layout']],
      ['ie_simulation', '系统仿真与建模', 'System Simulation and Modelling', ['ie_what']],
      ['ie_project', '项目进度与网络计划', 'Project Scheduling and Network Planning', ['ie_line']],
      ['ie_econ', '工程经济与成本分析', 'Engineering Economy and Cost Analysis', ['ie_what']],
      ['ie_case', '工业工程案例分析', 'Case Analysis in Industrial Engineering', ['ie_lean', 'ie_project', 'ie_ergonomics']],
    ],
  },
  {
    id: 'ecommerce', name: '电子商务概论', nameEn: 'Introduction to E-Commerce',
    disciplines: ['1208'], prereqCourses: ['management_information_systems', 'marketing'], tag: '电子商务',
    nodes: [
      ['ec_what', '电子商务模式与业态', 'E-Commerce Models and Formats', ['信息系统与管理决策']],
      ['ec_platform', '电商平台与架构', 'E-Commerce Platforms and Architecture', ['ec_what']],
      ['ec_payment', '电子支付与结算', 'Electronic Payment and Settlement', ['ec_what']],
      ['ec_shop', '网店运营与商品管理', 'Online Store Operations and Merchandising', ['ec_platform']],
      ['ec_security', '电子商务安全与信用', 'E-Commerce Security and Trust', ['ec_payment']],
      ['ec_marketing', '网络营销与流量运营', 'Online Marketing and Traffic Operations', ['ec_shop']],
      ['ec_data', '电商数据与用户行为', 'E-Commerce Data and User Behaviour', ['ec_platform']],
      ['ec_logistics', '电商物流与订单履约', 'E-Commerce Logistics and Fulfilment', ['ec_shop']],
      ['ec_law', '电商法律与监管合规', 'E-Commerce Law and Compliance', ['ec_security']],
      ['ec_crossborder', '跨境电商', 'Cross-Border E-Commerce', ['ec_platform']],
      ['ec_social', '社交电商与直播带货', 'Social Commerce and Livestream Selling', ['ec_marketing']],
      ['ec_case', '电子商务案例分析', 'Case Analysis in E-Commerce', ['ec_social', 'ec_logistics', 'ec_law']],
    ],
  },
  {
    id: 'tourism_management', name: '旅游管理概论', nameEn: 'Introduction to Tourism Management',
    disciplines: ['1209'], prereqCourses: ['management_principles', 'marketing'], tag: '旅游管理',
    nodes: [
      ['tm_what', '旅游与旅游系统', 'Tourism and the Tourism System', ['管理的本质与职能']],
      ['tm_demand', '旅游需求与消费行为', 'Tourism Demand and Consumer Behaviour', ['tm_what']],
      ['tm_resource', '旅游资源与开发', 'Tourism Resources and Development', ['tm_what']],
      ['tm_product', '旅游产品与线路设计', 'Tourism Products and Itinerary Design', ['tm_resource']],
      ['tm_market', '旅游市场与营销', 'Tourism Markets and Marketing', ['tm_demand']],
      ['tm_agency', '旅行社与旅游中介', 'Travel Agencies and Intermediaries', ['tm_product']],
      ['tm_hotel', '酒店与住宿管理', 'Hotel and Accommodation Management', ['tm_what']],
      ['tm_scenic', '景区运营与门票经济', 'Scenic Area Operations and Ticketing', ['tm_resource']],
      ['tm_guide', '导游服务与解说', 'Guiding Services and Interpretation', ['tm_agency']],
      ['tm_transport', '旅游交通与出行', 'Tourism Transport and Travel', ['tm_product']],
      ['tm_planning', '旅游规划与目的地管理', 'Tourism Planning and Destination Management', ['tm_resource']],
      ['tm_impact', '旅游影响与可持续', 'Tourism Impacts and Sustainability', ['tm_planning']],
      ['tm_digital', '智慧旅游与在线平台', 'Smart Tourism and Online Platforms', ['tm_market']],
      ['tm_case', '旅游管理案例分析', 'Case Analysis in Tourism Management', ['tm_impact', 'tm_digital', 'tm_guide']],
    ],
  },
  {
    id: 'art_theory', name: '艺术概论', nameEn: 'Introduction to Art Theory',
    disciplines: ['1301'], prereqCourses: ['chinese_history'], tag: '艺术学',
    nodes: [
      ['art_what', '艺术的本质与门类', 'Nature and Categories of Art', ['史前与早期文明']],
      ['art_origin', '艺术的起源与演变', 'Origins and Evolution of Art', ['art_what']],
      ['art_category', '艺术门类与分类', 'Classification of Art Forms', ['art_what']],
      ['art_aesthetic', '审美与艺术欣赏', 'Aesthetics and Art Appreciation', ['art_what']],
      ['art_creation', '艺术创作与灵感', 'Artistic Creation and Inspiration', ['art_what']],
      ['art_language', '艺术语言与媒介', 'Artistic Language and Media', ['art_creation']],
      ['art_symbol', '象征与意象', 'Symbol and Imagery', ['art_language']],
      ['art_style', '风格与流派', 'Style and Schools', ['art_category']],
      ['art_critique', '艺术批评与理论', 'Art Criticism and Theory', ['art_aesthetic']],
      ['art_society', '艺术与社会文化', 'Art, Society and Culture', ['art_origin']],
      ['art_market', '艺术市场与传播', 'Art Market and Dissemination', ['art_society']],
      ['art_compare', '中西艺术比较', 'Comparative Study of Chinese and Western Art', ['art_style', 'art_society']],
    ],
  },
  {
    id: 'music_theory', name: '基本乐理', nameEn: 'Fundamentals of Music Theory',
    disciplines: ['1302'], prereqCourses: ['science_primary'], tag: '音乐',
    nodes: [
      ['mt_sound', '声音与音高', 'Sound and Pitch', ['声音的产生与传播']],
      ['mt_pitch', '音名与音高体系', 'Note Names and Pitch Systems', ['mt_sound']],
      ['mt_notation', '记谱法与五线谱', 'Notation and the Staff', ['mt_pitch']],
      ['mt_note_value', '音符与时值', 'Notes and Durations', ['mt_notation']],
      ['mt_rhythm', '节奏与节拍', 'Rhythm and Beat', ['mt_sound']],
      ['mt_meter', '拍子与节拍类型', 'Metre and Time Signatures', ['mt_rhythm']],
      ['mt_interval', '音程与音阶', 'Intervals and Scales', ['mt_pitch']],
      ['mt_mode', '调式与调性', 'Modes and Tonality', ['mt_interval']],
      ['mt_chord', '和弦与和声进行', 'Chords and Harmonic Progressions', ['mt_mode']],
      ['mt_timbre', '音色与乐器法', 'Timbre and Instrumentation', ['mt_sound']],
      ['mt_form', '曲式与音乐结构', 'Musical Form and Structure', ['mt_notation', 'mt_timbre']],
      ['mt_solfeggio', '视唱练耳', 'Sight-Singing and Ear Training', ['mt_note_value', 'mt_interval']],
      ['mt_analysis', '音乐作品分析', 'Analysis of Musical Works', ['mt_form', 'mt_mode']],
    ],
  },
  {
    id: 'film_theory', name: '影视艺术概论', nameEn: 'Introduction to Film and Television Art',
    disciplines: ['1303'], prereqCourses: ['art_theory'], tag: '影视艺术',
    nodes: [
      ['ft_what', '影视艺术的特征', 'Characteristics of Film and Television Art', ['艺术的本质与门类']],
      ['ft_language', '镜头与视听语言', 'Shots and Audiovisual Language', ['ft_what']],
      ['ft_shot', '景别与镜头运动', 'Shot Sizes and Camera Movement', ['ft_language']],
      ['ft_editing', '剪辑与蒙太奇', 'Editing and Montage', ['ft_language']],
      ['ft_sound', '影视声音与配乐', 'Film Sound and Score', ['ft_what']],
      ['ft_script', '剧本与叙事结构', 'Screenplay and Narrative Structure', ['ft_what']],
      ['ft_character', '人物塑造与表演', 'Characterisation and Acting', ['ft_script']],
      ['ft_genre', '类型片与电影流派', 'Genres and Film Movements', ['ft_editing']],
      ['ft_director', '导演艺术与作者论', 'Directing and Auteur Theory', ['ft_editing', 'ft_character']],
      ['ft_tv', '电视节目与综艺', 'Television Programmes and Variety Shows', ['ft_sound']],
      ['ft_production', '影视制作流程', 'Film and Television Production Workflow', ['ft_shot', 'ft_sound']],
      ['ft_review', '影视批评与赏析', 'Film Criticism and Appreciation', ['ft_genre', 'ft_director']],
    ],
  },
  {
    id: 'fine_arts', name: '美术史', nameEn: 'History of Fine Arts',
    disciplines: ['1304'], prereqCourses: ['art_theory'], tag: '美术',
    nodes: [
      ['fa_what', '美术与造型艺术', 'Fine Arts and Plastic Arts', ['艺术的本质与门类']],
      ['fa_line', '线条、色彩与构图', 'Line, Colour and Composition', ['fa_what']],
      ['fa_prehistoric', '史前与原始美术', 'Prehistoric and Primitive Art', ['fa_what']],
      ['fa_ancient', '古希腊罗马美术', 'Ancient Greek and Roman Art', ['fa_what']],
      ['fa_medieval', '中世纪与宗教美术', 'Medieval and Religious Art', ['fa_ancient']],
      ['fa_renaissance', '文艺复兴美术', 'Renaissance Art', ['fa_ancient']],
      ['fa_baroque', '巴洛克与洛可可', 'Baroque and Rococo', ['fa_renaissance']],
      ['fa_modern', '现代艺术流派', 'Modern Art Movements', ['fa_what']],
      ['fa_china', '中国绘画与书法', 'Chinese Painting and Calligraphy', ['fa_what']],
      ['fa_sculpture', '雕塑与建筑艺术', 'Sculpture and Architecture', ['fa_what']],
      ['fa_appreciation', '美术作品鉴赏', 'Appreciation of Artworks', ['fa_renaissance', 'fa_modern', 'fa_china']],
      ['fa_museum', '美术馆与策展', 'Art Museums and Curating', ['fa_appreciation', 'fa_line']],
    ],
  },
  {
    id: 'design_intro', name: '设计概论', nameEn: 'Introduction to Design',
    disciplines: ['1305'], prereqCourses: ['art_theory'], tag: '设计学',
    nodes: [
      ['di_what', '设计的本质与领域', 'Nature and Fields of Design', ['艺术的本质与门类']],
      ['di_history', '设计史与设计运动', 'Design History and Movements', ['di_what']],
      ['di_form', '形态与构成基础', 'Form and Composition Basics', ['di_what']],
      ['di_color', '色彩设计与配色', 'Colour Design and Schemes', ['di_form']],
      ['di_typography', '字体与版式设计', 'Typography and Layout Design', ['di_form']],
      ['di_thinking', '设计思维与创新方法', 'Design Thinking and Innovation Methods', ['di_what']],
      ['di_user', '用户研究与需求分析', 'User Research and Requirements', ['di_thinking']],
      ['di_interaction', '交互与体验设计', 'Interaction and Experience Design', ['di_user']],
      ['di_visual', '视觉传达与品牌设计', 'Visual Communication and Brand Design', ['di_color', 'di_typography']],
      ['di_product', '产品与工业设计', 'Product and Industrial Design', ['di_form']],
      ['di_environment', '环境与空间设计', 'Environmental and Spatial Design', ['di_form']],
      ['di_service', '服务设计与社会创新', 'Service Design and Social Innovation', ['di_thinking']],
      ['di_practice', '设计表达与实践', 'Design Representation and Practice', ['di_visual', 'di_product']],
    ],
  },
  {
    id: 'art_primary', name: '小学艺术', nameEn: 'Primary School Art',
    disciplines: ['1301', '1302', '1304'], prereqCourses: [], stage: 'primary', tag: '艺术',
    nodes: [
      ['artp_sense', '艺术感受与欣赏', 'Artistic Perception and Appreciation', []],
      ['artp_line', '线条与涂画', 'Lines and Drawing', ['artp_sense']],
      ['artp_color', '色彩与形状', 'Colour and Shape', ['artp_sense']],
      ['artp_draw', '绘画与表现', 'Painting and Expression', ['artp_line']],
      ['artp_sing', '唱歌与节奏', 'Singing and Rhythm', ['artp_sense']],
      ['artp_rhythm', '拍手与节拍', 'Clapping and Beat', ['artp_sing']],
      ['artp_listen', '聆听与音乐感受', 'Listening and Musical Feeling', ['artp_sense']],
      ['artp_craft', '手工与材料', 'Crafts and Materials', ['artp_sense']],
      ['artp_folk', '民间艺术与传统', 'Folk Art and Tradition', ['artp_sense']],
      ['artp_imagine', '想象与创意表达', 'Imagination and Creative Expression', ['artp_craft']],
      ['artp_show', '艺术展演与交流', 'Performance and Sharing', ['artp_sing', 'artp_draw']],
      ['artp_appreciate', '作品欣赏与评述', 'Appreciation and Comment on Artworks', ['artp_listen', 'artp_draw']],
    ],
  },
  {
    id: 'art_middle', name: '初中艺术', nameEn: 'Middle School Art',
    disciplines: ['1301', '1302', '1304'], prereqCourses: ['art_primary'], stage: 'middle', tag: '艺术',
    nodes: [
      ['artm_form', '造型与色彩表现', 'Form and Colour Expression', ['绘画与表现', '色彩与形状']],
      ['artm_sketch', '素描与写生', 'Sketching and Drawing from Life', ['artm_form']],
      ['artm_perspective', '透视与构图', 'Perspective and Composition', ['artm_form']],
      ['artm_pitch', '音高与音准', 'Pitch and Intonation', ['拍手与节拍']],
      ['artm_notation', '简谱与识谱', 'Numbered Notation and Score Reading', ['artm_pitch']],
      ['artm_ensemble', '合唱与合奏', 'Choral and Instrumental Ensemble', ['artm_notation', '唱歌与节奏']],
      ['artm_masterpiece', '中外艺术名作', 'Masterworks of Chinese and World Art', ['作品欣赏与评述']],
      ['artm_style', '风格与流派初步', 'Style and Schools: An Introduction', ['artm_masterpiece']],
      ['artm_design', '设计与生活', 'Design and Everyday Life', ['artm_perspective']],
      ['artm_poster', '海报与版式', 'Posters and Layout', ['artm_perspective', 'artm_design']],
      ['artm_stage', '表演与舞台', 'Performance and Stagecraft', ['artm_ensemble']],
      ['artm_appreciate', '艺术鉴赏与评述', 'Art Appreciation and Criticism', ['artm_style', 'artm_poster']],
    ],
  },
  {
    id: 'art_hs', name: '高中艺术', nameEn: 'High School Art',
    disciplines: ['1301', '1302', '1304'], prereqCourses: ['art_middle'], stage: 'high_school', tag: '艺术',
    nodes: [
      ['arth_aesthetic', '审美与艺术观念', 'Aesthetics and Artistic Concepts', ['艺术鉴赏与评述']],
      ['arth_art_history', '中外艺术史脉络', 'Outline of Chinese and World Art History', ['arth_aesthetic']],
      ['arth_language', '艺术语言与表现手法', 'Artistic Language and Techniques', ['arth_aesthetic']],
      ['arth_music_genre', '音乐体裁与形式', 'Musical Genres and Forms', ['合唱与合奏']],
      ['arth_harmony', '和声与曲式初步', 'Harmony and Musical Form: An Introduction', ['arth_music_genre']],
      ['arth_fine_arts', '中西绘画与雕塑', 'Chinese and Western Painting and Sculpture', ['arth_art_history']],
      ['arth_film', '影视与新媒体艺术', 'Film, Television and New Media Art', ['arth_aesthetic']],
      ['arth_design', '设计艺术与形式美', 'Design Art and Formal Beauty', ['arth_aesthetic']],
      ['arth_critique', '艺术批评与鉴赏方法', 'Methods of Art Criticism and Connoisseurship', ['arth_language', 'arth_art_history']],
      ['arth_create', '艺术创作与实践', 'Artistic Creation and Practice', ['arth_design', 'arth_music_genre']],
      ['arth_culture', '艺术与文化传统', 'Art and Cultural Tradition', ['arth_art_history']],
      ['arth_modern', '现代艺术思潮', 'Trends in Modern Art', ['arth_critique', 'arth_film']],
    ],
  },
  {
    // ★ 不新开根：小学信息科技挂在「小学数学」的两个节点上（原来的结构缺口是
    //   本科《程序设计基础》直接挂在高中数学《常用逻辑用语》上，中间整个学段是空的）
    id: 'info_primary', name: '小学信息科技', nameEn: 'Primary School Information Technology',
    disciplines: ['0809'], prereqCourses: [], stage: 'primary', tag: '信息科技',
    nodes: [
      ['ipt_binary', '二进制与数制', 'Binary and Number Systems', ['数位与十进制']],
      ['ipt_info', '信息与信息表示', 'Information and Its Representation', ['数据的收集与整理']],
      ['ipt_encode', '编码与符号', 'Encoding and Symbols', ['ipt_binary']],
      ['ipt_data', '数据与图表', 'Data and Charts', ['ipt_info']],
      ['ipt_net', '网络与信息传递', 'Networks and Information Transfer', ['ipt_info']],
      ['ipt_tools', '数字工具与文件', 'Digital Tools and Files', ['ipt_info']],
      ['ipt_safety', '密码与信息安全', 'Passwords and Information Security', ['ipt_net']],
      ['ipt_sequence', '顺序与步骤', 'Sequence and Steps', ['ipt_data']],
      ['ipt_cond', '条件与判断', 'Conditions and Decisions', ['ipt_sequence']],
      ['ipt_loop', '重复与循环', 'Repetition and Loops', ['ipt_sequence']],
      ['ipt_algo', '算法与流程', 'Algorithms and Flowcharts', ['ipt_cond', 'ipt_loop']],
      ['ipt_program', '图形化编程', 'Visual Programming', ['ipt_algo']],
      ['ipt_ethics', '信息社会与网络礼仪', 'Information Society and Netiquette', ['ipt_safety', 'ipt_tools']],
    ],
  },
  {
    id: 'info_middle', name: '初中信息科技', nameEn: 'Middle School Information Technology',
    disciplines: ['0809'], prereqCourses: ['info_primary'], stage: 'middle', tag: '信息科技',
    nodes: [
      ['imt_encoding', '字符编码与压缩', 'Character Encoding and Compression', ['编码与符号']],
      ['imt_data', '数据与文件', 'Data and Files', ['数据与图表', '数据的分析']],
      ['imt_database', '数据管理与查询', 'Data Management and Querying', ['imt_data']],
      ['imt_network', '网络协议与地址', 'Network Protocols and Addresses', ['网络与信息传递']],
      ['imt_security', '信息安全与隐私', 'Information Security and Privacy', ['密码与信息安全']],
      ['imt_algo', '算法与程序设计', 'Algorithms and Programming', ['算法与流程']],
      ['imt_control', '分支与循环结构', 'Branching and Loop Structures', ['imt_algo']],
      ['imt_variable', '变量与数据类型', 'Variables and Data Types', ['imt_algo']],
      ['imt_function', '函数与模块化', 'Functions and Modularisation', ['imt_control', 'imt_variable']],
      ['imt_debug', '调试与错误排查', 'Debugging and Troubleshooting', ['imt_control']],
      ['imt_simulation', '仿真与建模体验', 'Simulation and Modelling Experience', ['imt_data']],
      ['imt_ai', '智能应用与体验', 'Intelligent Applications: A First Look', ['imt_data']],
      ['imt_ethics', '网络行为与信息伦理', 'Online Behaviour and Information Ethics', ['imt_security']],
    ],
  },
  {
    id: 'info_hs', name: '高中信息科技', nameEn: 'High School Information Technology',
    disciplines: ['0809'], prereqCourses: ['info_middle'], stage: 'high_school', tag: '信息科技',
    nodes: [
      ['iht_struct', '数据结构初步', 'Data Structures: An Introduction', ['函数与模块化']],
      ['iht_algo_design', '算法设计与复杂度', 'Algorithm Design and Complexity', ['调试与错误排查']],
      ['iht_oop', '面向对象与抽象', 'Object Orientation and Abstraction', ['iht_struct']],
      ['iht_system', '操作系统与资源管理', 'Operating Systems and Resource Management', ['iht_struct']],
      ['iht_db', '数据库与信息系统', 'Databases and Information Systems', ['数据管理与查询']],
      ['iht_network', '计算机网络的层次', 'Layers of Computer Networks', ['网络协议与地址']],
      ['iht_web', '网页与互联网应用', 'Web Pages and Internet Applications', ['iht_network']],
      ['iht_security', '加密与安全防护', 'Encryption and Security Protection', ['信息安全与隐私']],
      ['iht_ai', '人工智能初步', 'Foundations of Artificial Intelligence', ['智能应用与体验']],
      ['iht_analyze', '数据分析与可视化', 'Data Analysis and Visualisation', ['数据与文件']],
      ['iht_ethics', '信息伦理与数字公民', 'Information Ethics and Digital Citizenship', ['iht_web', 'iht_security']],
      ['iht_society', '信息系统与社会', 'Information Systems and Society', ['iht_ethics']],
      ['iht_project', '信息系统项目实践', 'Information System Project Practice', ['iht_oop', 'iht_analyze']],
    ],
  },
  {
    id: 'forestry', name: '林学', nameEn: 'Forestry',
    disciplines: ['0905'], prereqCourses: ['agronomy'], tag: '林学',
    nodes: [
      ['fr_what', '森林资源与林业', 'Forest Resources and Forestry', ['森林培育与经营']],
      ['fr_tree', '树木学与树种识别', 'Dendrology and Tree Identification', ['fr_what']],
      ['fr_silviculture', '造林与更新', 'Afforestation and Regeneration', ['fr_what']],
      ['fr_stand', '林分结构与生长', 'Stand Structure and Growth', ['fr_silviculture']],
      ['fr_ecology', '森林生态与生物多样性', 'Forest Ecology and Biodiversity', ['fr_what']],
      ['fr_inventory', '森林调查与资源清查', 'Forest Inventory and Survey', ['fr_stand']],
      ['fr_pest', '森林病虫害防治', 'Forest Pest and Disease Control', ['fr_tree']],
      ['fr_fire', '林火管理与防火', 'Forest Fire Management', ['fr_what']],
      ['fr_soil', '林地土壤与养分', 'Forest Soil and Nutrients', ['fr_ecology']],
      ['fr_timber', '木材与林产品利用', 'Timber and Forest Product Utilisation', ['fr_stand']],
      ['fr_manage', '森林经营管理与规划', 'Forest Management and Planning', ['fr_inventory']],
      ['fr_service', '森林生态服务与碳汇', 'Forest Ecosystem Services and Carbon Sinks', ['fr_ecology']],
      ['fr_case', '林学案例分析', 'Case Analysis in Forestry', ['fr_manage', 'fr_service', 'fr_pest']],
    ],
  },
  {
    id: 'animal_science', name: '动物科学', nameEn: 'Animal Science',
    disciplines: ['0903'], prereqCourses: ['agronomy'], tag: '动物生产',
    nodes: [
      ['an_what', '动物生产与畜牧业', 'Animal Production and Livestock Farming', ['畜禽饲养管理']],
      ['an_breed', '动物遗传育种', 'Animal Genetics and Breeding', ['an_what']],
      ['an_nutrition', '动物营养与饲料', 'Animal Nutrition and Feed', ['an_what']],
      ['an_physiology', '动物生理与泌乳', 'Animal Physiology and Lactation', ['an_what']],
      ['an_feeding', '饲养标准与日粮配合', 'Feeding Standards and Ration Formulation', ['an_nutrition']],
      ['an_reproduction', '动物繁殖与人工授精', 'Animal Reproduction and Insemination', ['an_breed']],
      ['an_health', '动物疫病与防疫', 'Animal Disease and Epidemic Prevention', ['an_physiology']],
      ['an_env', '畜禽环境与福利', 'Livestock Environment and Welfare', ['an_feeding']],
      ['an_poultry', '家禽生产', 'Poultry Production', ['an_feeding']],
      ['an_ruminant', '猪牛羊生产', 'Pig, Cattle and Sheep Production', ['an_feeding']],
      ['an_product', '畜产品加工与质量', 'Animal Product Processing and Quality', ['an_health']],
      ['an_farm', '牧场经营与效益分析', 'Farm Management and Profitability', ['an_env', 'an_product']],
      ['an_case', '动物生产案例分析', 'Case Analysis in Animal Production', ['an_farm']],
    ],
  },
  {
    id: 'pharmacy', name: '药学', nameEn: 'Pharmacy',
    disciplines: ['1007'], prereqCourses: ['basic_medicine'], tag: '药学',
    nodes: [
      ['ph_what', '药物与药学', 'Drugs and Pharmacy', ['生理学总论与稳态']],
      ['ph_action', '药物作用与受体', 'Drug Action and Receptors', ['ph_what']],
      ['ph_pk', '药物代谢动力学', 'Pharmacokinetics', ['ph_action']],
      ['ph_pd', '药效动力学与剂量', 'Pharmacodynamics and Dosage', ['ph_action']],
      ['ph_chem', '药物化学与构效关系', 'Medicinal Chemistry and Structure-Activity', ['ph_what']],
      ['ph_analysis', '药物分析与质量控制', 'Drug Analysis and Quality Control', ['ph_chem']],
      ['ph_form', '药剂学与剂型设计', 'Pharmaceutics and Dosage Form Design', ['ph_what']],
      ['ph_prep', '制剂工艺与给药系统', 'Formulation Technology and Delivery Systems', ['ph_form']],
      ['ph_toxic', '毒理学与不良反应', 'Toxicology and Adverse Reactions', ['ph_action']],
      ['ph_clinical', '临床用药与合理用药', 'Clinical and Rational Drug Use', ['ph_pd', 'ph_toxic']],
      ['ph_antibiotic', '抗菌药物与耐药性', 'Antimicrobials and Resistance', ['ph_action']],
      ['ph_biotech', '生物技术药物', 'Biotechnology-Derived Drugs', ['ph_chem']],
      ['ph_regulation', '药品法规与药品管理', 'Drug Regulation and Administration', ['ph_analysis']],
    ],
  },
  {
    id: 'statistics', name: '统计学', nameEn: 'Statistics',
    disciplines: ['0712'], prereqCourses: ['math_probability'], tag: '统计学',
    nodes: [
      ['st_what', '统计与数据', 'Statistics and Data', ['数理统计基础']],
      ['st_collect', '抽样方法与调查设计', 'Sampling Methods and Survey Design', ['st_what']],
      ['st_desc', '描述统计与图表', 'Descriptive Statistics and Charts', ['st_what']],
      ['st_index', '统计指数与综合评价', 'Statistical Indices and Composite Evaluation', ['st_desc']],
      ['st_quality', '统计质量控制', 'Statistical Quality Control', ['st_desc']],
      ['st_timeseries', '时间序列分析', 'Time Series Analysis', ['st_desc']],
      ['st_regression', '回归与相关分析', 'Regression and Correlation Analysis', ['st_what']],
      ['st_multivariate', '多元统计分析', 'Multivariate Statistical Analysis', ['st_regression']],
      ['st_bayes', '贝叶斯统计方法', 'Bayesian Statistical Methods', ['st_what']],
      ['st_compute', '统计计算与软件', 'Statistical Computing and Software', ['st_desc']],
      ['st_indicator', '社会经济统计指标', 'Socio-Economic Statistical Indicators', ['st_index']],
      ['st_decision', '统计决策与风险', 'Statistical Decision Making and Risk', ['st_bayes']],
      ['st_application', '统计应用与案例分析', 'Statistical Applications and Case Analysis', ['st_multivariate', 'st_timeseries', 'st_decision']],
    ],
  },
  {
    // ★ 补齐三门中国 K12 必修国家课程：历史 / 地理 / 道德与法治（思想政治）。
    //   此前 K12 只有 数学·科学、语文·英语、艺术、信息科技 —— 这三门完全没有。
    //   刻意保持「浅」：高中历史最高 d9，正好接在本科「中国古代史(d10)」之下而不推深。
    id: 'history_middle', name: '初中历史', nameEn: 'Middle School History',
    disciplines: ['0601'], prereqCourses: [], stage: 'middle', tag: '历史',
    nodes: [
      ['hmt_time', '历史的时序与年代', 'Chronology and Historical Periods', ['时间单位']],
      ['hmt_source', '史料与实物证据', 'Historical Sources and Material Evidence', ['hmt_time']],
      ['hmt_ancient_cn', '中国古代的朝代更替', 'Dynastic Succession in Ancient China', ['hmt_time']],
      ['hmt_world_ancient', '世界古代文明', 'Ancient World Civilisations', ['hmt_time']],
      ['hmt_modern_cn', '中国近代的变革', 'China\u2019s Modern Transformations', ['hmt_ancient_cn']],
      ['hmt_world_modern', '世界近代的兴起', 'Rise of the Modern World', ['hmt_world_ancient']],
      ['hmt_map', '历史地图与地理', 'Historical Maps and Geography', ['hmt_source']],
      ['hmt_economy', '古代经济与农业', 'Ancient Economy and Agriculture', ['hmt_ancient_cn']],
      ['hmt_culture', '古代思想与文化', 'Ancient Thought and Culture', ['hmt_ancient_cn']],
      ['hmt_society', '古代社会与生活', 'Ancient Society and Daily Life', ['hmt_ancient_cn']],
      ['hmt_people', '历史人物与评价', 'Historical Figures and Judgements', ['hmt_ancient_cn']],
      ['hmt_compare', '中外历史比较', 'Comparative History', ['hmt_modern_cn', 'hmt_world_modern']],
      ['hmt_method', '史料分析与历史解释', 'Source Analysis and Historical Interpretation', ['hmt_source']],
    ],
  },
  {
    id: 'history_hs', name: '高中历史', nameEn: 'High School History',
    disciplines: ['0601'], prereqCourses: ['history_middle'], stage: 'high_school', tag: '历史',
    nodes: [
      ['hht_historiography', '历史解释与史学方法', 'Historical Interpretation and Method', ['史料分析与历史解释']],
      ['hht_ancient_cn', '中国古代的政治制度', 'Political Institutions of Ancient China', ['中国古代的朝代更替']],
      ['hht_modern_cn', '中国近代化历程', 'China\u2019s Road to Modernisation', ['中国近代的变革']],
      ['hht_world_modern', '世界近现代的变迁', 'The Modern World in Transition', ['世界近代的兴起']],
      ['hht_politics', '中西政治制度比较', 'Comparing Chinese and Western Institutions', ['hht_ancient_cn']],
      ['hht_reform', '改革与革命', 'Reform and Revolution', ['hht_modern_cn', 'hht_world_modern']],
      ['hht_economy', '近代经济与社会变迁', 'Modern Economic and Social Change', ['hht_modern_cn']],
      ['hht_thought', '近代思想解放潮流', 'Modern Intellectual Emancipation', ['hht_modern_cn']],
      ['hht_war', '两次世界大战与格局', 'The Two World Wars and the World Order', ['hht_world_modern']],
      ['hht_evidence', '史料实证与历史论证', 'Evidence-Based Historical Argument', ['hht_historiography']],
      ['hht_global', '全球化与当代世界', 'Globalisation and the Contemporary World', ['hht_war']],
      ['hht_modernisation', '现代化的路径', 'Paths of Modernisation', ['hht_reform', 'hht_economy']],
      ['hht_writing', '历史论述与写作', 'Historical Writing and Argument', ['hht_evidence']],
    ],
  },
  {
    id: 'geography_middle', name: '初中地理', nameEn: 'Middle School Geography',
    disciplines: ['0705'], prereqCourses: [], stage: 'middle', tag: '地理',
    nodes: [
      ['gmt_map', '地图与经纬网', 'Maps, Longitude and Latitude', ['点、线、面']],
      ['gmt_climate', '天气与气候', 'Weather and Climate', ['水与空气']],
      ['gmt_terrain', '地形与地貌', 'Terrain and Landforms', ['gmt_map']],
      ['gmt_water', '河流与水资源', 'Rivers and Water Resources', ['gmt_climate']],
      ['gmt_world', '世界地理概况', 'Overview of World Geography', ['gmt_map']],
      ['gmt_china', '中国地理概况', 'Overview of China\u2019s Geography', ['gmt_terrain']],
      ['gmt_chart', '图表判读与地理信息', 'Reading Charts and Geographic Information', ['gmt_map']],
      ['gmt_env', '自然环境与人类活动', 'Natural Environment and Human Activity', ['gmt_climate', 'gmt_water']],
      ['gmt_population', '人口与聚落', 'Population and Settlements', ['gmt_china']],
      ['gmt_region', '区域差异与区域发展', 'Regional Difference and Development', ['gmt_china', 'gmt_world']],
      ['gmt_field', '地理观察与调查', 'Geographic Observation and Survey', ['gmt_chart']],
      ['gmt_resource', '自然资源与可持续发展', 'Natural Resources and Sustainability', ['gmt_env']],
      ['gmt_application', '地理实践与应用', 'Geographic Practice and Application', ['gmt_region', 'gmt_resource']],
    ],
  },
  {
    id: 'geography_hs', name: '高中地理', nameEn: 'High School Geography',
    disciplines: ['0705'], prereqCourses: ['geography_middle'], stage: 'high_school', tag: '地理',
    nodes: [
      ['ght_atmos', '气候与大气环流', 'Climate and Atmospheric Circulation', ['天气与气候', '自然环境与人类活动']],
      ['ght_hydro', '洋流与水循环', 'Ocean Currents and the Water Cycle', ['河流与水资源']],
      ['ght_litho', '地貌与地质作用', 'Landforms and Geological Processes', ['地形与地貌']],
      ['ght_soil_bio', '土壤与植被', 'Soils and Vegetation', ['ght_litho']],
      ['ght_gis', '地理信息技术与遥感', 'Geographic Information Technology and Remote Sensing', ['图表判读与地理信息']],
      ['ght_population', '人口与城市化', 'Population and Urbanisation', ['人口与聚落']],
      ['ght_industry', '产业区位与产业转移', 'Industrial Location and Relocation', ['区域差异与区域发展']],
      ['ght_natural', '自然环境的整体性', 'Unity of the Natural Environment', ['ght_atmos', 'ght_hydro', 'ght_soil_bio']],
      ['ght_transport', '交通与区域联系', 'Transport and Regional Linkages', ['ght_industry']],
      ['ght_global', '全球环境问题', 'Global Environmental Problems', ['ght_natural']],
      ['ght_human', '人文地理与区域发展', 'Human Geography and Regional Development', ['ght_population', 'ght_transport']],
      ['ght_region', '区域可持续发展', 'Regional Sustainable Development', ['ght_natural', 'ght_human']],
      ['ght_survey', '地理调查与规划', 'Geographic Survey and Planning', ['ght_region', 'ght_gis']],
    ],
  },
  {
    // 「规则/是非/公民」推不出前置（与「审美」同类），所以独立成根。
    id: 'civics_primary', name: '小学道德与法治', nameEn: 'Primary School Morality and Rule of Law',
    disciplines: ['0301'], prereqCourses: [], stage: 'primary', tag: '道德与法治',
    nodes: [
      ['ctp_self', '认识我自己', 'Knowing Myself', []],
      ['ctp_family', '家庭与亲情', 'Family and Kinship', ['ctp_self']],
      ['ctp_school', '学校与班级生活', 'School and Class Life', ['ctp_self']],
      ['ctp_country', '国旗国歌与祖国', 'National Flag, Anthem and Homeland', ['ctp_self']],
      ['ctp_community', '社区与公共服务', 'Community and Public Services', ['ctp_school']],
      ['ctp_rules', '规则与秩序', 'Rules and Order', ['ctp_school']],
      ['ctp_nature_love', '爱护自然与环境', 'Caring for Nature and the Environment', ['ctp_community']],
      ['ctp_manners', '文明礼貌与公德', 'Manners and Public Morality', ['ctp_rules']],
      ['ctp_safety', '安全与自护', 'Safety and Self-Protection', ['ctp_rules']],
      ['ctp_fairness', '公平与尊重他人', 'Fairness and Respect for Others', ['ctp_manners']],
      ['ctp_honesty', '诚实守信与责任', 'Honesty and Responsibility', ['ctp_manners']],
      ['ctp_law_around', '法律就在身边', 'Law All Around Us', ['ctp_safety']],
      ['ctp_citizen', '小小公民与参与', 'Being a Young Citizen', ['ctp_law_around', 'ctp_fairness']],
    ],
  },
  {
    id: 'civics_middle', name: '初中道德与法治', nameEn: 'Middle School Morality and Rule of Law',
    disciplines: ['0301'], prereqCourses: ['civics_primary'], stage: 'middle', tag: '道德与法治',
    nodes: [
      ['cmt_public_order', '社会生活与公共秩序', 'Social Life and Public Order', ['小小公民与参与']],
      ['cmt_rule_law', '规则与法律', 'Rules and Law', ['法律就在身边']],
      ['cmt_morality', '道德与美德', 'Morality and Virtue', ['cmt_public_order']],
      ['cmt_constitution', '宪法与公民权利', 'Constitution and Civil Rights', ['cmt_rule_law']],
      ['cmt_law_life', '法律与日常生活', 'Law in Everyday Life', ['cmt_rule_law']],
      ['cmt_duty', '公民的义务与责任', 'Civic Duties and Responsibilities', ['cmt_constitution']],
      ['cmt_rule_of_law', '法治与依法治国', 'The Rule of Law', ['cmt_constitution']],
      ['cmt_national', '国情与基本制度', 'National Conditions and Basic Institutions', ['cmt_public_order']],
      ['cmt_economy_life', '经济生活与消费', 'Economic Life and Consumption', ['cmt_public_order']],
      ['cmt_culture_cn', '中华文化与民族精神', 'Chinese Culture and National Spirit', ['cmt_national']],
      ['cmt_politics_life', '政治生活与参与', 'Political Life and Participation', ['cmt_national']],
      ['cmt_global', '国际视野与全球治理', 'Global Vision and Governance', ['cmt_national']],
      ['cmt_practice', '道德与法治实践', 'Moral and Legal Practice', ['cmt_rule_of_law', 'cmt_culture_cn']],
    ],
  },
  {
    id: 'politics_hs', name: '高中思想政治', nameEn: 'High School Ideology and Politics',
    disciplines: ['0302'], prereqCourses: ['civics_middle'], stage: 'high_school', tag: '思想政治',
    nodes: [
      ['pht_economy', '经济制度与市场', 'Economic Systems and Markets', ['经济生活与消费']],
      ['pht_marxism', '马克思主义的世界观', 'The Marxist Worldview', ['国情与基本制度']],
      ['pht_rights', '公民权利与义务', 'Civil Rights and Duties', ['公民的义务与责任']],
      ['pht_law_base', '法治国家与法律体系', 'Rule-of-Law State and Legal System', ['法治与依法治国']],
      ['pht_socialism', '中国特色社会主义', 'Socialism with Chinese Characteristics', ['pht_marxism']],
      ['pht_politics', '政治制度与民主', 'Political Institutions and Democracy', ['政治生活与参与']],
      ['pht_culture', '文化传承与文化自信', 'Cultural Heritage and Confidence', ['中华文化与民族精神']],
      ['pht_economics', '市场经济与宏观调控', 'Market Economy and Macro-Regulation', ['pht_economy']],
      ['pht_philosophy', '辩证唯物主义与认识论', 'Dialectical Materialism and Epistemology', ['pht_marxism']],
      ['pht_dialectics', '唯物辩证法与矛盾观', 'Materialist Dialectics and Contradiction', ['pht_philosophy']],
      ['pht_value', '价值判断与价值选择', 'Value Judgement and Choice', ['pht_philosophy']],
      ['pht_global', '国际政治与经济', 'International Politics and Economics', ['国际视野与全球治理']],
      ['pht_participate', '政治参与与公共事务', 'Political Participation and Public Affairs', ['pht_politics']],
    ],
  },
  {
    // 「体育与健康」是 2022 国家课程方案里唯一还缺的必修课。
    // 锚点选「人体器官与健康」(小学科学, d1) 而非「生物的基本特征」(d0)：
    //   体育的第一课不是"生命 vs 非生命"，而是"先认识自己的身体，再学怎么用身体运动"。
    // 不新开根（与「审美」不同：运动技能虽无知识性前置，但健康知识确实依赖人体/生理）。
    id: 'pe_primary', name: '小学体育与健康', nameEn: 'Primary School Physical Education and Health',
    disciplines: ['0402'], prereqCourses: [], stage: 'primary', tag: '体育与健康',
    nodes: [
      ['pep_movement', '身体活动与基本动作', 'Body Movement and Fundamental Actions', ['人体器官与健康']],
      ['pep_locomotion', '走、跑、跳、投', 'Walking, Running, Jumping and Throwing', ['pep_movement']],
      ['pep_balance', '平衡与滚翻', 'Balance and Rolling', ['pep_movement']],
      ['pep_ball_game', '球类游戏与手脚协调', 'Ball Games and Hand-Foot Coordination', ['pep_locomotion']],
      ['pep_rhythm', '韵律活动与音乐律动', 'Rhythmic Activities and Movement to Music', ['pep_balance']],
      ['pep_swim_safety', '游泳入门与水上安全', 'Introductory Swimming and Water Safety', ['pep_locomotion']],
      ['pep_fitness', '体能要素与身体素质', 'Fitness Components and Physical Qualities', ['pep_locomotion']],
      ['pep_posture', '体态与用眼卫生', 'Posture and Eye-Care Hygiene', ['pep_movement']],
      // 健康常识直接挂「人体器官与健康」—— 营养/发育本就是人体认知的后继，
      // 不该绕经「体态」那种教学顺序边（“不懂体态也能学营养”）。
      ['pep_nutrition', '营养与健康饮食', 'Nutrition and Healthy Eating', ['人体器官与健康']],
      ['pep_safety_self', '运动安全与自我保护', 'Sports Safety and Self-Protection', ['pep_movement']],
      ['pep_growth', '身体发育与青春期启蒙', 'Physical Development and Early Puberty Education', ['pep_nutrition']],
      ['pep_teamwork', '团队合作与公平竞赛', 'Teamwork and Fair Play', ['pep_ball_game']],
      ['pep_habit', '坚持锻炼的习惯与作息', 'Exercise Habits and Daily Routine', ['pep_growth', 'pep_safety_self']],
    ],
  },
  {
    id: 'pe_middle', name: '初中体育与健康', nameEn: 'Middle School Physical Education and Health',
    disciplines: ['0402'], prereqCourses: ['pe_primary'], stage: 'middle', tag: '体育与健康',
    nodes: [
      ['pem_fitness_train', '体能训练的原理与方法', 'Principles and Methods of Fitness Training', ['坚持锻炼的习惯与作息']],
      ['pem_endurance', '有氧耐力与心肺功能', 'Aerobic Endurance and Cardiorespiratory Function', ['pem_fitness_train']],
      ['pem_strength', '力量训练与核心稳定', 'Strength Training and Core Stability', ['pem_fitness_train']],
      ['pem_flexibility', '柔韧性与关节活动度', 'Flexibility and Joint Range of Motion', ['pem_fitness_train']],
      ['pem_speed_agility', '速度、灵敏与协调', 'Speed, Agility and Coordination', ['pem_fitness_train']],
      ['pem_track_field', '田径：跑、跳、投的技术', 'Athletics: Techniques of Running, Jumping and Throwing', ['pem_speed_agility']],
      ['pem_ball_tactics', '球类运动的战术与配合', 'Tactics and Teamwork in Ball Games', ['pem_speed_agility']],
      ['pem_gymnastics', '体操与器械练习', 'Gymnastics and Apparatus Work', ['pem_strength']],
      ['pem_swimming', '游泳与救生技能', 'Swimming and Lifesaving Skills', ['pem_endurance']],
      ['pem_warmup', '准备活动与整理放松', 'Warm-Up and Cool-Down', ['pem_fitness_train']],
      ['pem_injury_prevent', '运动损伤的预防与处理', 'Prevention and First Aid of Sports Injuries', ['pem_warmup']],
      ['pem_adolescent', '青春期健康与心理调适', 'Adolescent Health and Psychological Adjustment', ['pem_fitness_train']],
      ['pem_lifelong', '终身体育与运动处方', 'Lifelong Sport and Exercise Prescription', ['pem_adolescent', 'pem_ball_tactics']],
    ],
  },
  {
    id: 'pe_hs', name: '高中体育与健康', nameEn: 'High School Physical Education and Health',
    disciplines: ['0402'], prereqCourses: ['pe_middle'], stage: 'high_school', tag: '体育与健康',
    nodes: [
      ['peh_health_fitness', '健康体能与运动能力评估', 'Assessing Health-Related Fitness and Motor Ability', ['终身体育与运动处方']],
      ['peh_aerobic_plan', '有氧运动处方的制定', 'Designing an Aerobic Exercise Prescription', ['peh_health_fitness']],
      ['peh_strength_plan', '力量训练计划的制定', 'Designing a Strength Training Programme', ['peh_health_fitness']],
      ['peh_ball_special', '球类专项运动技能', 'Sport-Specific Ball Skills', ['peh_health_fitness']],
      ['peh_athletics_swim', '田径与游泳专项技能', 'Sport-Specific Athletics and Swimming Skills', ['peh_health_fitness']],
      ['peh_traditional', '武术与传统体育', 'Martial Arts and Traditional Sports', ['peh_athletics_swim']],
      ['peh_dance', '健美操与体育舞蹈', 'Aerobics and Dance Sport', ['peh_strength_plan']],
      ['peh_energy', '运动中的能量供应', 'Energy Supply During Exercise', ['peh_aerobic_plan']],
      ['peh_training_load', '训练负荷与疲劳恢复', 'Training Load and Recovery from Fatigue', ['peh_strength_plan']],
      // 专项技能与健康科学两条平行线，不要串成一条长链（那是教学顺序，不是先修）
      ['peh_injury_rehab', '运动损伤的康复与防护', 'Rehabilitation and Protection of Sports Injuries', ['peh_health_fitness']],
      ['peh_sport_psych', '体育精神与心理调节', 'Sportsmanship and Psychological Regulation', ['peh_ball_special']],
      ['peh_sport_culture', '体育赛事与体育文化', 'Sports Events and Sports Culture', ['peh_sport_psych']],
      ['peh_health_manage', '健康管理与生活方式', 'Health Management and Lifestyle', ['peh_injury_rehab', 'peh_sport_psych']],
    ],
  },
]

// 原地改名（修 B 类「XX学」、C 类超长名、中文名重复）
const RENAMES = {
  eth_meta: ['元伦理与道德语言', 'Metaethics and Moral Language'],
  phh_song_ming: ['宋明理学与心性论', 'Neo-Confucianism and the Philosophy of Mind-Nature'],
  phi_religion: ['宗教与信仰的哲学', 'Philosophy of Religion and Belief'],
  phi_science: ['科学哲学与科学方法', 'Philosophy and Method of Science'],
  phi_language: ['意义与指称理论', 'Theories of Meaning and Reference'],
  log_proposition: ['命题与联结词', 'Propositions and Connectives'],
  log_predicate: ['量词与谓词分析', 'Quantifiers and Predicate Analysis'],
  mb_central_bank: ['中央银行与政策工具', 'Central Banking and Policy Tools'],
  fin_tax_types: ['主要税种与税制结构', 'Major Taxes and Tax Structure'],
  eco_inference: ['回归的假设检验', 'Inference in Regression'],
  eco_iv: ['工具变量与两阶段估计', 'Instrumental Variables and Two-Stage Estimation'],
  eco_gauss_markov: ['回归的经典假设', 'Classical Assumptions of Regression'],
  eco_data: ['经济数据类型与描述统计', 'Economic Data Types and Descriptive Statistics'],
  inv_portfolio: ['投资组合与有效前沿', 'Portfolios and the Efficient Frontier'],
  mac_consumption: ['消费与生命周期理论', 'Consumption and the Life-Cycle Theory'],
  eth_technology: ['科技与人工智能伦理', 'Ethics of Technology and AI'],
  fin_expenditure: ['财政支出与绩效评价', 'Public Expenditure and Performance'],
  it_fdi: ['跨国公司与直接投资', 'Multinational Firms and FDI'],
  log_applied: ['逻辑的应用', 'Applications of Logic'],
  pol_politics: ['政治学的基本问题', 'Basic Questions of Political Science'],
  marx_communism: ['共产主义与人的发展', 'Communism and Human Development'],
  ehist_system: ['现代学校制度的形成', 'Formation of Modern School Systems'],
  spo_nerve: ['神经控制与运动技能', 'Neural Control and Motor Skills'],
  wld_ww1: ['一战与凡尔赛体系', 'World War I and the Versailles System'],
  wld_ww2: ['二战与战后秩序', 'World War II and the Postwar Order'],
  mis_data: ['数据管理与资源规划', 'Data Management and Resource Planning'],
  hr_planning: ['人力资源规划与岗位分析', 'HR Planning and Job Analysis'],
  agri_coop: ['农业合作与经营主体', 'Cooperatives and Operating Entities'],
  agri_factor: ['农业生产要素与土地', 'Agricultural Factors and Land'],
  mkt_analysis: ['营销数据分析与评估', 'Marketing Analytics and Evaluation'],
  di_form: ['形态与空间构成', 'Form and Spatial Composition'],
}

// 向「已有课程」补充节点（用于把点数不足的课程补到 12 点以上）
const EXTRA = [
  { course: 'public_finance', disciplines: ['0202'], tag: '财政学', nodes: [
    ['fin_transfer', '转移性支出与社会保障', 'Transfer Payments and Social Security', ['fin_expenditure']],
    ['fin_tax_burden', '宏观税负与最优税制', 'Tax Burden and Optimal Taxation', ['fin_tax_principle']],
  ] },
  { course: 'money_banking', disciplines: ['0203'], tag: '金融学', nodes: [
    ['mb_bank_regulation', '银行监管与资本充足率', 'Banking Regulation and Capital Adequacy', ['mb_regulation']],
    ['mb_derivative', '衍生品市场与金融创新', 'Derivatives Markets and Financial Innovation', ['mb_market']],
  ] },
  { course: 'investment', disciplines: ['0203'], tag: '金融学', nodes: [
    ['inv_bond_strategy', '债券投资策略与免疫', 'Bond Investment Strategies and Immunization', ['inv_bond']],
    ['inv_fund', '基金评价与资产配置', 'Fund Evaluation and Asset Allocation', ['inv_portfolio']],
  ] },
  { course: 'international_trade', disciplines: ['0204'], tag: '国际经济与贸易', nodes: [
    ['it_export_credit', '出口信贷与贸易融资', 'Export Credit and Trade Finance', ['it_policy']],
    ['it_fx_hedge', '汇率风险与套期保值', 'Exchange Rate Risk and Hedging', ['it_balance']],
  ] },
  { course: 'microeconomics', disciplines: ['0201'], tag: '经济学', nodes: [
    ['mic_scarcity', '稀缺性与机会成本', 'Scarcity and Opportunity Cost', ['需求、供给与市场均衡']],
    ['mic_budget', '预算约束与偏好', 'Budget Constraints and Preferences', ['消费者行为与效用论']],
    ['mic_choice', '效用最大化与需求', 'Utility Maximisation and Demand', ['消费者行为与效用论']],
    ['mic_slutsky', '替代效应与收入效应', 'Substitution and Income Effects', ['消费者行为与效用论']],
    ['mic_intertemporal', '跨期选择与不确定性', 'Intertemporal Choice and Uncertainty', ['消费者行为与效用论']],
    ['mic_isoquant', '等产量线与技术替代', 'Isoquants and Technical Substitution', ['生产与成本理论']],
    ['mic_scale', '规模报酬与长期成本', 'Returns to Scale and Long-Run Cost', ['生产与成本理论']],
    ['mic_perfect_comp', '完全竞争市场', 'Perfect Competition', ['市场结构与厂商均衡']],
    ['mic_monopoly', '垄断与价格歧视', 'Monopoly and Price Discrimination', ['市场结构与厂商均衡']],
    ['mic_monopolistic', '垄断竞争与产品差异', 'Monopolistic Competition and Product Differentiation', ['市场结构与厂商均衡']],
    ['mic_wage', '劳动市场与工资决定', 'Labour Markets and Wage Determination', ['要素市场与收入分配']],
    ['mic_externality_policy', '外部性与公共政策', 'Externalities and Public Policy', ['公共品与外部性']],
    ['mic_mechanism', '机制设计与拍卖', 'Mechanism Design and Auctions', ['信息不对称与激励']],
  ] },
  { course: 'math_probability', disciplines: ['0701'], tag: '概率论', nodes: [
    ['prob_combinatorics', '排列组合与古典概型', 'Combinatorics and the Classical Model', ['随机事件与概率']],
    ['prob_independence', '独立性与伯努利试验', 'Independence and Bernoulli Trials', ['随机事件与概率']],
    ['prob_common_dist', '常见分布族', 'Families of Common Distributions', ['随机变量及其分布']],
    ['prob_cond_dist', '条件分布与独立性', 'Conditional Distributions and Independence', ['多维随机变量']],
    ['prob_cov', '协方差与相关系数', 'Covariance and Correlation', ['数学期望与方差']],
    ['prob_sufficient', '充分统计量与完备性', 'Sufficient Statistics and Completeness', ['数理统计基础']],
    ['prob_interval', '区间估计', 'Interval Estimation', ['参数估计']],
    ['prob_decision', '统计决策与贝叶斯方法', 'Statistical Decision Theory and Bayesian Methods', ['参数估计']],
    ['prob_test_power', '两类错误与检验功效', 'Type I/II Errors and Test Power', ['假设检验']],
    ['prob_nonparam', '非参数检验', 'Nonparametric Tests', ['假设检验']],
  ] },
  { course: 'sociology', disciplines: ['0303'], tag: '社会学', nodes: [
    ['soc_perspective', '社会学的视角与想象', 'The Sociological Perspective and Imagination', ['社会与社会结构']],
    ['soc_theory', '社会学理论流派', 'Schools of Sociological Theory', ['社会与社会结构']],
    ['soc_status', '社会地位与角色冲突', 'Social Status and Role Conflict', ['社会互动与社会角色']],
    ['soc_primary_group', '初级群体与次级群体', 'Primary and Secondary Groups', ['群体与组织']],
    ['soc_bureaucracy', '科层制与组织理论', 'Bureaucracy and Organisation Theory', ['群体与组织']],
    ['soc_agents', '社会化的机构', 'Agents of Socialisation', ['文化与社会化']],
    ['soc_inequality', '不平等与社会排斥', 'Inequality and Social Exclusion', ['社会分层与阶级']],
    ['soc_poverty', '贫困与社会保障', 'Poverty and Social Security', ['社会流动']],
    ['soc_deviance_theory', '越轨的社会学解释', 'Sociological Explanations of Deviance', ['社会规范与越轨']],
    ['soc_urbanization', '城市化与流动人口', 'Urbanisation and Migrant Populations', ['城市与社区']],
    ['soc_aging', '老龄化与社会政策', 'Ageing and Social Policy', ['人口与社会变迁']],
  ] },
  { course: 'history_hs', disciplines: ['0601'], tag: '历史', nodes: [
    ['hht_overview', '中国古代史的阶段特征', 'Periodisation of Ancient Chinese History', ['hht_ancient_cn', 'hht_politics', 'hht_thought']],
  ] },
  { course: 'management_principles', disciplines: ['1201'], tag: '管理学', nodes: [
    ['mgmt_role', '管理者的角色与技能', 'Managerial Roles and Skills', ['管理的本质与职能']],
    ['mgmt_env', '组织环境与利益相关者', 'Organisational Environment and Stakeholders', ['管理的本质与职能']],
    ['mgmt_strategy_intro', '战略与竞争优势', 'Strategy and Competitive Advantage', ['计划与目标体系']],
    ['mgmt_objective', '目标设定与关键结果', 'Goal Setting and Key Results', ['计划与目标体系']],
    ['mgmt_group_decision', '群体决策与团队决策', 'Group and Team Decision Making', ['决策方法与有限理性']],
    ['mgmt_span', '管理幅度与层级', 'Span of Control and Hierarchy', ['组织设计与组织结构']],
    ['mgmt_control_process', '控制过程与偏差纠正', 'Control Process and Corrective Action', ['控制职能与控制方法']],
    ['mgmt_change_model', '变革模型与变革阻力', 'Change Models and Resistance', ['组织变革与创新']],
    ['mgmt_ethics_decision', '伦理决策与社会责任', 'Ethical Decision Making and Responsibility', ['企业社会责任与可持续']],
  ] },
]

// ════════════════════════════════════════════════════════════════════════════
//  展开与校验
// ════════════════════════════════════════════════════════════════════════════
const existingNodes = readJson('nodes.json')
const existingCourses = readJson('courses.json').courses
const existingEdges = readJson('edges.json').edges

const nodeById = new Map(existingNodes.map(n => [n.id, n]))
const idByName = new Map()
for (const n of existingNodes) {
  const arr = idByName.get(n.name) ?? []
  arr.push(n.id)
  idByName.set(n.name, arr)
}

// 幂等：已存在的课程整门跳过（其节点/边已在之前批次写入）
const pending = SEED.filter(c => !existingCourses.some(e => e.id === c.id)).map(c => ({ ...c, isNew: true }))
// 补充节点也幂等：已存在的节点不再重复写
const extras = EXTRA
  .filter(c => existingCourses.some(e => e.id === c.course))
  .map(c => ({ ...c, id: c.course, isNew: false, nodes: c.nodes.filter(n => !nodeById.has(n[0])) }))
  .filter(c => c.nodes.length)
const allUnits = [...pending, ...extras]

const newIds = new Set()
for (const c of allUnits) for (const n of c.nodes) newIds.add(n[0])
// 新节点也可用「中文名」被引用（含前向引用，因此先整表建索引）
const newIdByName = new Map()
for (const c of allUnits) for (const n of c.nodes) {
  const arr = newIdByName.get(n[1]) ?? []
  arr.push(n[0])
  newIdByName.set(n[1], arr)
}
const dupInSeed = []
{
  const seen = new Set()
  for (const c of allUnits) for (const n of c.nodes) {
    if (seen.has(n[0])) dupInSeed.push(n[0])
    seen.add(n[0])
    if (nodeById.has(n[0])) dupInSeed.push(n[0] + '（与已有节点冲突）')
  }
}

const problems = []
if (dupInSeed.length) problems.push('新节点 id 重复/冲突：' + dupInSeed.join(', '))

function resolveRef(ref) {
  if (newIds.has(ref)) return ref
  if (nodeById.has(ref)) return ref
  const nBy = newIdByName.get(ref)
  if (nBy && nBy.length === 1) return nBy[0]
  if (nBy && nBy.length > 1) {
    problems.push(`新节点中文名不唯一：${ref} → ${nBy.join(', ')}`)
    return null
  }
  const byName = idByName.get(ref)
  if (byName && byName.length === 1) return byName[0]
  if (byName && byName.length > 1) {
    problems.push(`按名引用不唯一：${ref} → ${byName.join(', ')}`)
    return null
  }
  problems.push(`找不到前置：${ref}`)
  return null
}

const outNodes = []
const outEdges = []
const outCourses = []
const resolvedEdges = new Set()

for (const c of allUnits) {
  const isNewCourse = c.isNew !== false
  if (isNewCourse) {
    outCourses.push(
      `    { "id": ${JSON.stringify(c.id)}, "name": ${JSON.stringify(c.name)},` +
      ` "nameEn": ${JSON.stringify(c.nameEn)}, "stage": ${JSON.stringify(c.stage ?? 'undergrad')},` +
      ` "disciplines": [${c.disciplines.map(d => JSON.stringify(d)).join(', ')}],` +
      ` "prereqCourses": [${(c.prereqCourses ?? []).map(d => JSON.stringify(d)).join(', ')}] },`,
    )
  }
  for (const [id, name, nameEn, refs] of c.nodes) {
    outNodes.push(
      `  { "id": ${JSON.stringify(id)}, "name": ${JSON.stringify(name)},` +
      ` "nameEn": ${JSON.stringify(nameEn)},` +
      ` "disciplines": [${c.disciplines.map(d => JSON.stringify(d)).join(', ')}],` +
      ` "courses": [${JSON.stringify(c.id)}], "tags": [${JSON.stringify(c.tag)}] },`,
    )
    for (const ref of refs ?? []) {
      const from = resolveRef(ref)
      if (!from) continue
      const key = from + '>' + id
      if (resolvedEdges.has(key)) continue
      resolvedEdges.add(key)
      outEdges.push(
        `    { "from": ${JSON.stringify(from)}, "to": ${JSON.stringify(id)},` +
        ` "type": "prereq", "status": "accepted", "source": "curriculum" },`,
      )
    }
  }
}

console.log(`新增课程 ${pending.length} · 补节点课程 ${extras.length} · 新节点 ${outNodes.length} · 新边 ${outEdges.length} · 改名 ${Object.keys(RENAMES).length} · problems ${problems.length}`)
for (const p of problems) console.log('PROBLEM ' + p)
const byGroup = {}
for (const c of pending) byGroup[c.disciplines[0].slice(0, 2)] = (byGroup[c.disciplines[0].slice(0, 2)] ?? 0) + 1
console.log('按门类新增课程数：' + JSON.stringify(byGroup))

/** 在 JSON 文件的数组结尾 `]` 之前插入若干行（文本级，保留原排版） */
function appendLines(text, lines, label) {
  if (!lines.length) return text
  const matches = [...text.matchAll(/\n([ \t]*)\]/g)]
  if (!matches.length) throw new Error(`${label}: 找不到数组结尾`)
  const m = matches[matches.length - 1]
  let head = text.slice(0, m.index)
  const tail = text.slice(m.index)
  if (!head.endsWith(',') && !head.trimEnd().endsWith('[')) head += ','
  // 最后一个插入行不能带尾随逗号，否则 `…,]` 不是合法 JSON
  const body = lines.slice()
  if (body.length) body[body.length - 1] = body[body.length - 1].replace(/,\s*$/, '')
  return head + '\n' + body.join('\n') + tail
}

if (process.argv.includes('--apply')) {
  if (problems.length) {
    console.log('有 PROBLEM，拒绝写入。')
    process.exit(1)
  }
  const nText = appendLines(readFileSync(nodesPath, 'utf8'), outNodes, 'nodes.json')
  const eText = appendLines(readFileSync(edgesPath, 'utf8'), outEdges, 'edges.json')
  const cText = outCourses.length
    ? appendLines(readFileSync(coursesPath, 'utf8'), outCourses, 'courses.json')
    : readFileSync(coursesPath, 'utf8')
  writeFileSync(nodesPath, nText, 'utf8')
  writeFileSync(edgesPath, eText, 'utf8')
  writeFileSync(coursesPath, cText, 'utf8')
  // ── 收尾清理 ①：边去重（同 from→to 只保留第一条）──
  // 起因：某次 apply 中途失败后重跑，边被写了两遍（节点行坏了、边行是好的）。
  {
    const lines = readFileSync(edgesPath, 'utf8').split('\n')
    const seen = new Set()
    const out = []
    let dropped = 0
    for (const l of lines) {
      const m = l.match(/"from": "([^"]+)", "to": "([^"]+)"/)
      if (m) {
        const k = m[1] + '>' + m[2]
        if (seen.has(k)) {
          dropped++
          continue
        }
        seen.add(k)
      }
      out.push(l)
    }
    let t = out.join('\n')
    // 若删掉的最后一行正好是数组末元素，会出现尾随逗号
    t = t.replace(/,(\s*\]\s*\}$)/, '$1').replace(/,(\s*\]\s*)$/, '$1')
    writeFileSync(edgesPath, t, 'utf8')
    console.log('边去重：删除 ' + dropped + ' 条')
  }

  // ── 收尾清理 ②：原地改名（逐行用 id 定位，避免模板字符串正则）──
  let renamed = 0
  {
    const lines = readFileSync(nodesPath, 'utf8').split('\n')
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/"id": "([a-z0-9_]+)"/)
      if (!m) continue
      const r = RENAMES[m[1]]
      if (!r) continue
      lines[i] = lines[i]
        .replace(/"name": "[^"]*"/, '"name": ' + JSON.stringify(r[0]))
        .replace(/"nameEn": "[^"]*"/, '"nameEn": ' + JSON.stringify(r[1]))
      renamed++
    }
    writeFileSync(nodesPath, lines.join('\n'), 'utf8')
    console.log('原地改名：' + renamed + ' 处（表中共 ' + Object.keys(RENAMES).length + ' 条）')
  }
  // 写后立即回读校验
  const N2 = readJson('nodes.json')
  const E2 = readJson('edges.json').edges
  const C2 = readJson('courses.json').courses
  console.log(`回读：节点 ${N2.length} · 边 ${E2.length} · 课程 ${C2.length} · 改名 ${renamed}`)
  const missing = N2.filter(n => !n.id || !n.name).length
  if (missing) { console.log('回读发现异常节点', missing); process.exit(1) }
} else {
  console.log('（dry-run，未写入；加 --apply 生效）')
}
