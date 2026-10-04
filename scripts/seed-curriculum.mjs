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
      ` "nameEn": ${JSON.stringify(c.nameEn)}, "stage": "undergrad",` +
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
