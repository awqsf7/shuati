// 1:1 port of SampleBankProvider.kt
window.SampleBankProvider = {
  createTemplateBank() {
    const bankId = 'template-starter-bank';
    return {
      id: bankId,
      name: '示例模板题库（可随时删除）',
      description: '演示章节分组、多选、错题本与「太简单了」斩题动效',
      createdAt: Date.now(),
      questions: [
        {
          id: 'tpl-1',
          bankId,
          chapter: '第一章 快速上手',
          type: 'SINGLE',
          stem: '遇到一眼就会的送分题时，点击答题页右上角的哪一个按钮可以直接剔除？',
          options: [
            '「太简单了」斩题按钮',
            '返回上一页',
            '退出软件',
            '重置全部进度'
          ],
          answers: [0],
          explanation: '点击「太简单了」会触发飞出斩除动效，题目会自动归入已斩简单题列表，后续刷题不再重复出现，随时可在管理页恢复。',
          images: [],
          explanationImages: []
        },
        {
          id: 'tpl-2',
          bankId,
          chapter: '第一章 快速上手',
          type: 'TRUE_FALSE',
          stem: '导入 JSON 或 CSV 题库时，只要填写了 chapter / 章节 字段，软件就会自动按章节归类。',
          options: ['正确', '错误'],
          answers: [0],
          explanation: '软件内置章节识别引擎，支持按章节展示刷题进度，并可针对薄弱章节单独练习。',
          images: [],
          explanationImages: []
        },
        {
          id: 'tpl-3',
          bankId,
          chapter: '第一章 快速上手',
          type: 'MULTIPLE',
          stem: '（多选）在「题库管理」页面中，你可以通过哪些方式导入自己的题库？',
          options: [
            '从设备选择 .json 题库导入',
            '从设备选择 .csv 表格导入',
            '直接粘贴 JSON 或 CSV 文本一键导入',
            '复制内置标准模板快速制作自己的题库'
          ],
          answers: [0, 1, 2, 3],
          explanation: '四种方式全部支持！推荐使用 JSON、ZIP 图文包或 Excel 另存为 UTF-8 CSV 表格导入。',
          images: [],
          explanationImages: []
        },
        {
          id: 'tpl-4',
          bankId,
          chapter: '第二章 刷题机制',
          type: 'SINGLE',
          stem: '当你答错一道题时，系统会自动帮你做什么？',
          options: [
            '立即弹出解析并自动收录到「错题本」',
            '直接跳过不提示答案',
            '清空当前连击并退出练习',
            '删除该题目'
          ],
          answers: [0],
          explanation: '答错的题目会自动加入错题本并记录错误次数；你可以随时手动将其移出错题本。',
          images: [],
          explanationImages: []
        },
        {
          id: 'tpl-5',
          bankId,
          chapter: '第二章 刷题机制',
          type: 'SINGLE',
          stem: '连续答对多道题目时，界面顶部会触发什么激励反馈？',
          options: [
            '连击火焰徽章弹跳 + 彩色纸屑庆祝动效',
            '黑屏休眠',
            '关闭声音',
            '无任何反馈'
          ],
          answers: [0],
          explanation: '连续答对会触发活力连击计数与纸屑粒子庆祝动效，让刷题更有正反馈！',
          images: [],
          explanationImages: []
        }
      ]
    };
  }
};
