// 解析器单元测试：node --test scripts/test_parsers.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parseListPage } from "../src/listParser.js";
import { parseDetailPage, isValidDetail } from "../src/detailParser.js";

test("列表页：标题拆分、评分、日期、短评、总数", () => {
  const html = `
    <h1>我看过的影视(2)</h1>
    <span class="thispage" data-total-page="1"></span>
    <div class="item comment-item">
      <div class="pic"><a class="nbg"><img src="https://img1.doubanio.com/a.webp"></a></div>
      <div class="info"><ul>
        <li class="title"><a href="https://movie.douban.com/subject/12345/"><em>中文名 / Original Title</em></a></li>
        <li><span class="rating4-t"></span><span class="date">2026-12-01</span><span class="comment">不错</span><span class="pl">(12 有用)</span></li>
      </ul></div>
    </div>
    <div class="item comment-item">
      <div class="info"><ul>
        <li class="title"><a href="https://movie.douban.com/subject/67890/"><em>无评分电影</em></a></li>
        <li><span class="date">2026-11-30</span></li>
      </ul></div>
    </div>`;
  const { items, total, totalPage } = parseListPage(html);
  assert.equal(total, 2);
  assert.equal(totalPage, 1);
  assert.equal(items.length, 2);
  assert.equal(items[0].subject_id, "12345");
  assert.equal(items[0].title, "中文名");
  assert.equal(items[0].alt_title, "Original Title");
  assert.equal(items[0].my_rating, 4);
  assert.equal(items[0].my_comment_useful, 12);
  assert.equal(items[1].my_rating, null);
});

test("详情页：info 块解析与国家/类型拆分", () => {
  const html = `
    <h1><span property="v:itemreviewed">测试电影</span> <span class="year">(2018)</span></h1>
    <strong property="v:average"> 8.6 </strong><span property="v:votes">123456</span>
    <div id="info">
      导演: 导演甲 / 导演乙<br>
      主演: 演员一 / 演员二<br>
      类型: 剧情 / 犯罪<br>
      制片国家/地区: 中国大陆 / 中国香港<br>
      上映日期: 2018-07-05(中国大陆) / 2018-06-01(中国香港)<br>
      片长: 120分钟<br>
      又名: Test Movie / 测试<br>
      IMDb: tt1234567<br>
    </div>`;
  const d = parseDetailPage(html);
  assert.equal(d.title, "测试电影");
  assert.equal(d.year, "2018");
  assert.equal(d.douban_rating, 8.6);
  assert.equal(d.rating_count, 123456);
  assert.deepEqual(d.directors, ["导演甲", "导演乙"]);
  assert.deepEqual(d.genres, ["剧情", "犯罪"]);
  assert.deepEqual(d.countries, ["中国大陆", "中国香港"]);
  assert.equal(isValidDetail(d), true);
});

test("302 Found 占位页不会被当成合法详情", () => {
  const d = parseDetailPage("<html><body><h1>302 Found</h1></body></html>");
  assert.equal(d.title, "302 Found");
  assert.equal(isValidDetail(d), false);
});
