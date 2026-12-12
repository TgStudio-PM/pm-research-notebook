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
      "text": "遇到跨馆归还时，柜台会建立一条独立的转交流水。\n目前还要确认跨馆续借是否适用同一规则。"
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
          "end": 43,
          "quote": "目前还要确认跨馆续借是否适用同一规则。",
          "role": "challenges"
        }
      ]
    }
  ]
};
