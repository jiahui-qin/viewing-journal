// 展示页统计口径的单元测试：node --test scripts/test_stats.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { computeStats, processMovies, parseRuntime, isValidDetail } from "./build-site.mjs";

const rawMovies = [
  {
    subject_id: "1", title: "好片", my_rating: 5, my_date: "2026-12-16", my_comment: "很喜欢",
    detail: { title: "好片", year: "2020", douban_rating: 9.0, rating_count: 50000, runtime: "120分钟", directors: ["甲"], actors: ["乙"], genres: ["剧情"], countries: ["中国大陆"] },
  },
  {
    subject_id: "2", title: "损坏详情", my_rating: 3, my_date: "2026-12-15", my_comment: "还行",
    detail: { title: "302 Found", year: null, douban_rating: null, rating_count: null, runtime: null, directors: [], actors: [], genres: [], countries: [] },
  },
  {
    subject_id: "3", title: "高估的大片", my_rating: 1, my_date: "2026-12-14", my_comment: "",
    detail: { title: "高估的大片", year: "2021", douban_rating: 8.5, rating_count: 30000, runtime: "1 小时 30 分钟", directors: ["甲"], actors: ["乙"], genres: ["剧情"], countries: ["美国"] },
  },
  {
    subject_id: "4", title: "小众宝藏", my_rating: 5, my_date: "2026-12-13", my_comment: "",
    detail: { title: "小众宝藏", year: "2022", douban_rating: 6.0, rating_count: 2000, runtime: "100 分钟 / 85 分钟(删减版)", directors: ["丙"], actors: [], genres: ["科幻"], countries: ["日本"] },
  },
  { subject_id: "5", title: "没资料但五星", my_rating: 5, my_date: "2026-12-12", my_comment: null, detail: null },
  {
    subject_id: "6", title: "三百人评的宝藏", my_rating: 5, my_date: "2026-12-11", my_comment: "",
    detail: { title: "三百人评的宝藏", year: "2019", douban_rating: 7.0, rating_count: 300, runtime: "90分钟", directors: ["丁"], actors: [], genres: ["喜剧"], countries: ["法国"] },
  },
];

const processed = processMovies(rawMovies, new Set());
const stats = computeStats(processed);

test("无效详情（302 Found / null）被识别且排除出统计", () => {
  assert.equal(isValidDetail({ title: "302 Found", year: null }), false);
  assert.equal(isValidDetail({ title: "x", year: "2020" }), true);
  assert.equal(processed.find((m) => m.id === "2").hasDetail, false);
  assert.equal(processed.find((m) => m.id === "5").hasDetail, false);
  assert.equal(stats.withDetail, 4);
  assert.equal(stats.missingDetail, 2);
  // 损坏详情里的空类型/国家不会进入光谱
  assert.deepEqual([...stats.genreCounts.map((g) => g.name)].sort(), ["剧情", "喜剧", "科幻"].sort());
  assert.ok(stats.genreCounts.every((g) => g.name));
});

test("片长解析：分钟优先、支持小时、忽略加长版", () => {
  assert.equal(parseRuntime("100 分钟 / 85 分钟(删减版)"), 100);
  assert.equal(parseRuntime("1 小时 30 分钟"), 90);
  assert.equal(parseRuntime(null), 0);
});

test("分歧片单有评分人数门槛，避免小样本被叫“大众”", () => {
  assert.deepEqual(stats.treasures.map((t) => t.id), ["4", "1"]);
  assert.deepEqual(stats.overhyped.map((t) => t.id), ["3"]);
  // 6 号只有 300 人评，虽分歧不小也不能进“宝藏”；3 号 30000 人评可进“大众力捧”
  assert.ok(!stats.treasures.some((t) => t.id === "6"));
  assert.ok(stats.treasures.every((t) => t.votes >= 1000));
  assert.ok(stats.overhyped.every((t) => t.votes >= 10000));
});

test("年度趋势与年度回顾数据完整", () => {
  assert.equal(stats.yearTrend.length, 1);
  assert.equal(stats.yearTrend[0].year, "2026");
  assert.equal(stats.yearTrend[0].count, 6);
  assert.equal(stats.yearTrend[0].rated, 6);
  assert.equal(stats.yearTrend[0].avgMy, 4);
  // 2026-12-12 没短评，不进“新近手记”
  assert.deepEqual(stats.recentNoteIds, ["1", "2"]);
  assert.equal(stats.withComment, 2);
});

test("按年章节：自动选片去重、理由透明，单部年份不凑数", () => {
  const ch = stats.chapters[0];
  assert.equal(ch.year, "2026");
  assert.equal(ch.count, 6);
  assert.equal(ch.summary, "这一年你看了 6 部。");
  const ids = ch.picks.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ch.picks.length >= 2 && ch.picks.length <= 4);
  assert.ok(ch.picks.every((p) => p.reason && p.detail));
  // 只有 1 部的年份：只给“唯一一部”，不凑满 4 张
  const one = processMovies([{ subject_id: "9", title: "独一部", my_rating: 4, my_date: "2014-05-01", my_comment: "还行", detail: null }], new Set());
  const oneCh = computeStats(one).chapters[0];
  assert.equal(oneCh.count, 1);
  assert.equal(oneCh.picks.length, 1);
  assert.equal(oneCh.picks[0].reason, "唯一一部");
  assert.equal(oneCh.summary, "这一年你只看了 1 部。");
});

test("文案不写死数字，随数据变化", () => {
  assert.match(stats.desc.genre, /3 种类型/);
  assert.match(stats.desc.decade, /2020s/);
  assert.equal(stats.dataThrough, "2026-12-16");
});
