import axios from "axios";
import { config, baseUrl } from "./config.js";
import { randomDelay } from "./utils.js";

// 模拟桌面浏览器的请求头
const baseHeaders = {
  "User-Agent": config.userAgent,
  Cookie: config.cookie,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Referer: baseUrl,
  Connection: "keep-alive",
};

// 自定义错误：检测到登录墙 / 验证码
export class AuthWallError extends Error {
  constructor(msg) {
    super(msg);
    this.name = "AuthWallError";
  }
}

// axios 实例：不自动跟随 302，便于检测登录跳转；真正的重定向由 get() 手动跟随
const client = axios.create({
  baseURL: "https://movie.douban.com",
  timeout: 30000,
  maxRedirects: 0,
  validateStatus: (s) => s < 400, // 3xx 进入我们自己的处理
  headers: baseHeaders,
});

const MAX_REDIRECTS = 3;

// 把 Location 解析为绝对地址
function resolveLocation(location, fromUrl) {
  try {
    return new URL(location, fromUrl).href;
  } catch {
    return location;
  }
}

// 登录墙 / 验证码跳转
function checkRedirectAuth(location) {
  if (!location) return;
  if (/\/account\/login/i.test(location)) {
    throw new AuthWallError("被重定向到登录页，Cookie 可能已过期，请重新复制 DOUBAN_COOKIE");
  }
  if (/(sec\.douban\.com|\/misc\/sorry|captcha)/i.test(location)) {
    throw new AuthWallError("触发了豆瓣访问验证，请求过快或被风控。请暂停一段时间后重试");
  }
}

// 检查响应是否撞上登录墙 / 验证码，或只是重定向占位页
function checkAuthWall(html, status, headers) {
  if (status >= 300 && status < 400) {
    checkRedirectAuth(headers?.location || "");
    throw new Error(`HTTP ${status} 重定向未被跟随`);
  }
  if (typeof html === "string") {
    if (/\/account\/login|请先登录|登录豆瓣/.test(html) && html.length < 4000) {
      throw new AuthWallError("页面提示需要登录，Cookie 可能已过期，请重新复制 DOUBAN_COOKIE");
    }
    if (/请输入下面的验证码|访问验证|captcha/i.test(html) && html.length < 6000) {
      throw new AuthWallError("触发验证码，请求过快或被风控。请暂停一段时间后重试");
    }
    // 防御：302 响应体（"302 Found"）被当作正文返回，绝不能让上层解析成电影数据
    if (html.length < 300 && /^\s*3\d\d\s+(Found|Moved|Temporary|Permanent)/i.test(html)) {
      throw new Error("收到重定向占位页（如 302 Found）而非页面正文");
    }
  }
}

// 通用 GET：带重试 + 随机延迟 + 手动跟随非登录重定向
// kind: 'list' | 'detail' | 'poster'，用于选择请求间隔
export async function get(url, kind = "list") {
  let lastErr;
  for (let attempt = 1; attempt <= config.maxRetries; attempt++) {
    try {
      let target = url;
      let res;
      // 手动跟随 3xx（CDN 图片、详情页偶发跳转），登录墙/验证码跳转立即抛出
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        res = await client.get(target, {
          responseType: kind === "poster" ? "arraybuffer" : "text",
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers?.location || "";
          checkRedirectAuth(location);
          if (!location) throw new Error(`HTTP ${res.status} 重定向但缺少 Location`);
          if (hop === MAX_REDIRECTS) throw new Error(`重定向次数过多（超过 ${MAX_REDIRECTS} 次）`);
          target = resolveLocation(location, target.startsWith("http") ? target : "https://movie.douban.com" + target);
          continue;
        }
        break;
      }
      checkAuthWall(res.data, res.status, res.headers);
      // 请求成功后等待随机延迟，避免连续请求触发风控
      await randomDelay(...config.delay[kind]);
      return res;
    } catch (err) {
      lastErr = err;
      if (err instanceof AuthWallError) throw err; // 登录墙不重试，直接抛出

      const status = err.response?.status;
      const retryable =
        err.code === "ECONNABORTED" ||
        err.code === "ETIMEDOUT" ||
        status === 429 ||
        (status >= 500 && status < 600) ||
        (status >= 300 && status < 400) ||
        /重定向|占位页/.test(err.message || "");
      if (!retryable || attempt === config.maxRetries) throw err;

      // 指数退避：2s, 4s, 8s
      const backoff = 2000 * Math.pow(2, attempt - 1);
      console.warn(`  [重试 ${attempt}/${config.maxRetries}] ${status || err.code || err.message}，${backoff}ms 后重试`);
      await randomDelay(backoff, backoff + 1000);
    }
  }
  throw lastErr;
}

// 取列表页 HTML
export function getListHtml(start) {
  const url = `${baseUrl}?start=${start}&sort=time&type=all&filter=all&mode=grid`;
  return get(url, "list").then((res) => res.data);
}

// 取详情页 HTML
export function getDetailHtml(subjectId) {
  return get(`https://movie.douban.com/subject/${subjectId}/`, "detail").then(
    (res) => res.data
  );
}

// 下载海报，返回 Buffer
export async function getPosterBuffer(posterUrl) {
  const res = await get(posterUrl, "poster");
  return Buffer.from(res.data);
}
