const path = require('node:path')
const { chromium } = require('playwright')

const samples = [
  ['01', 'Дневник питания', [
    ['Завтрак', 'Овсянка, йогурт, ягоды'],
    ['Обед', 'Рис, курица, овощи'],
    ['Ужин', 'Картофель, рыба, салат'],
    ['Перекус', 'Творог и банан']
  ]],
  ['02', 'Итог дня', [
    ['Калории', '2 320 ккал'],
    ['Белки', '148 г'],
    ['Жиры', '72 г'],
    ['Углеводы', '270 г']
  ]]
]

async function capture() {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  })
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 630 } })
    for (const [id, title, rows] of samples) {
      await page.setContent(`<!doctype html><meta charset="utf-8"><style>
        *{box-sizing:border-box}
        body{margin:0;padding:32px;background:#eff2e7;color:#1b281d;font:18px -apple-system,sans-serif}
        small{font-weight:700;color:#315d3b;letter-spacing:.08em}
        h1{font-size:34px;margin:12px 0 24px}
        article{border-radius:16px;background:white;padding:13px 18px;margin:0 0 10px}
        article p{margin:5px 0 0;color:#465b48}
        footer{margin-top:24px;color:#425845;font-size:15px}
      </style><main><small>ПРИМЕР ОТЧЁТА</small><h1>${title}</h1>
      ${rows.map(([label, value]) => `<article><b>${label}</b><p>${value}</p></article>`).join('')}
      <footer>Вымышленные данные для показа ТЕМП</footer></main>`)
      await page.screenshot({path: path.join(__dirname, 'food-' + id + '.jpg'), quality: 86})
    }
  } finally {
    await browser.close()
  }
}

capture().catch(error => { console.error(error); process.exitCode = 1 })
