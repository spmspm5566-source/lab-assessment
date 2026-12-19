/**
 * Code.gs — 網頁入口
 * 所有畫面都在 index.html 內切換；身分由前端保存的 session token 決定，不放在網址參數。
 */

function doGet(e) {
  const t = HtmlService.createTemplateFromFile('index');
  t.initialView = (e && e.parameter && e.parameter.page === 'teacher') ? 'teacher' : 'student';
  return t.evaluate()
    .setTitle('實驗評量系統')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}
