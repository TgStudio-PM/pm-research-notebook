const ResearchExample = {
  "schema": 1,
  "title": "样书借阅 · 续借记录如何保留",
  "sources": [
    {
      "id": "s1",
      "name": "借阅员访谈 · 周一",
      "text": "我打开借阅详情时会先看归还日期。\n续借最好更新到期日，并保留原借阅记录。"
    },
    {
      "id": "s2",
      "name": "柜台走查 · 周三",
      "text": "遇到跨馆归还时，柜台会建立一条独立的转交流水。\n这次跨馆续借生成了新编号，详情页保留原借阅编号供查询。"
    }
  ],
  "findings": [
    {
      "id": "f1",
      "claim": "续借沿用原借阅记录",
      "status": "open",
      "decision": "请借阅员和跨馆柜台共同核对适用范围。",
      "citations": [
        {
          "source": "s1",
          "start": 17,
          "end": 36,
          "quote": "续借最好更新到期日，并保留原借阅记录。",
          "role": "supports"
        },
        {
          "source": "s2",
          "start": 24,
          "end": 51,
          "quote": "这次跨馆续借生成了新编号，详情页保留原借阅编号供查询。",
          "role": "challenges"
        }
      ]
    }
  ]
};
