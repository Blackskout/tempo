const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const context = vm.createContext({AbortSignal})
vm.runInContext(fs.readFileSync(__dirname + '/public/recognize.js', 'utf8'), context)
const read = text => Array.from(context.extract(text))

test('independent labels, horizontal summary and decimal comma', () => {
  assert.deepEqual(read('Калории 2380\nБелки 115\nЖиры 79\nУглеводы 245'), [2380,115,79,245])
  assert.deepEqual(read('Жиры Углев Белк Ккал\n54,1 212 126,5 1840'), [1840,126.5,54.1,212])
})
test('actual intake instead of target, percentages and remainder', () => {
  assert.deepEqual(read('Цель Ккал 2400\nСъедено Ккал 1 840\nБелки 115,1 / 160 г\nЖиры 79 98,75%\nОсталось углеводов 15'), [1840,115.1,79,null])
  for(const joiner of [' ', '.', '\u00a0', '\u202f']) {
    assert.equal(read('Калории 1'+joiner+'840')[0],1840)
  }
})
test('missing numbers are unknown, a genuine zero is kept', () => {
  assert.deepEqual(read('Жиры 0\nБелки\nКалории 99999'), [null,null,0,null])
})
test('server image is fetched before OCR, local JPEG stays local', async () => {
  const blob = new Blob(['sample'])
  const seen = []
  context.fetch = async path => {
    assert.equal(path,'/image/7/2026-12-15/abc')
    return {ok:true,blob:async()=>blob}
  }
  context.Tesseract = {createWorker:async()=>({
    recognize:async img=>{seen.push(img);return {data:{text:'Ккал 700'}}}
  })}
  await context.recognize('/image/7/2026-12-15/abc')
  await context.recognize('data:image/jpeg;base64,abc')
  assert.deepEqual(seen,[blob,'data:image/jpeg;base64,abc'])
})
