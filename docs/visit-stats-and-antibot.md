# 网站上线没几天，CPU 却被跑满了：一次从 Nginx 日志开始的排查

> 一个没有监控、没有访问统计的小站，怎么靠 `access.log` 找到问题。
> 前半段讲排查思路，后半段以影云CMS 为例，讲这类统计和防护是怎么做进去的。

---

## 一、出事了：第一反应是加配置，但加错了

一个普通的小网站，2 核 2G 的云服务器，上线还不到一周。

某天早上打开站点，转圈；SSH 上去，命令回显都卡。`top` 一看，PHP-FPM 的几个进程全是 90% 以上，负载跑到 8，内存也快满了。

后台没有任何访问统计，也没接第三方统计脚本。我不知道每天有多少人访问，更不知道这些人在看什么。第一反应很自然：是不是配置太小了？

于是加内存、调 `pm.max_children`、重启 PHP-FPM。网站恢复了几分钟，然后又卡了。

问题不在于机器扛不住，而在于**我根本不知道这些请求是谁发出来的**。加配置只是把崩溃时间往后推，请求还在源源不断地进来。

小站没有 APM、没有日志平台，能用的东西其实很朴素：

```bash
top
ps aux --sort=-%cpu | head
ss -s
```

先确认是 PHP 在忙，不是 MySQL、不是磁盘、不是带宽。确认之后，剩下的答案基本都在一个地方：Nginx 的访问日志。

---

## 二、翻日志：谁在反复请求

Nginx 默认的 combined 格式大概是这样：

```
$remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent "$http_referer" "$http_user_agent"
```

对应到日志里：

```
203.0.113.24 - - [09/Nov/2026:03:12:41 +0800] "GET /api/posts?page=37 HTTP/1.1" 200 18422 "-" "python-requests/2.31.0"
```

先用几条命令看全局：

```bash
# 当天总请求数
wc -l access.log

# 请求最多的 IP
awk '{print $1}' access.log | sort | uniq -c | sort -rn | head -20

# 请求最多的 URL
awk '{print $7}' access.log | sort | uniq -c | sort -rn | head -20

# UA 分布
awk -F'"' '{print $6}' access.log | sort | uniq -c | sort -rn | head -20

# 状态码分布
awk '{print $9}' access.log | sort | uniq -c | sort -rn
```

如果日志已经切割过，用 `zcat access.log.*.gz` 一起统计。

结果很有意思。

总请求一天十几万，但请求最多的十几个 IP 就占了一大半。它们请求的 URL 高度集中：

```
/api/posts?page=1
/api/posts?page=2
/api/posts?page=3
...
/api/track
/search?q=...
```

不是首页，不是文章页，不是 CSS、JS、图片，而是清一色的数据接口和搜索页。

再看 UA：

```
python-requests/2.31.0
Go-http-client/1.1
curl/8.4.0
(空)
Mozilla/5.0 ... Chrome/120.0
```

前三种是脚本工具的默认 UA；空 UA 更直接；伪装成 Chrome 的那部分，请求间隔非常规律，路径按页码递增，也不像真人。

再挑一个 IP 看它每分钟的请求量：

```bash
grep '203.0.113.24' access.log \
  | awk -F'[:[]' '{print $2":"$3":"$4}' \
  | sort | uniq -c | sort -rn | head
```

结果是每分钟几百次，持续几个小时，几乎没有中断。

到这一步，基本可以确定：**不是真人变多了，是有脚本在按页遍历接口。**

那这些 IP 是什么来路？把可疑 IP 填进去，用 `whois` 看一眼：

```bash
whois <IP> | grep -iE 'orgname|org-name|netname|country'
```

如果 `OrgName` 是 DigitalOcean、Vultr、AWS、阿里云、腾讯云这类机房，基本可以判断它不是家庭宽带用户。再看一批 IP，会发现它们分散在不同的 /24、不同的机房，但行为高度一致——这更像是批量采集或代理池，而不是某一个具体的人在访问。

这里有个很朴素但很好用的判断方法：

**真人打开一个页面，会顺带请求 CSS、JS、图片；只打 HTML 或接口、静态资源一个都不要的，大概率不是浏览器。**

---

## 三、判断：哪些能拦，哪些不能拦

发现一堆数据中心 IP，不代表全都能拉黑。

先分清三类：

- **搜索引擎蜘蛛**：Baiduspider、Googlebot、bingbot、Applebot。它们会带来收录和自然流量，不能一刀切。
- **采集器和 SEO 工具**：python-requests、Go-http-client、curl、SemrushBot、AhrefsBot。多数只消耗资源，不带来访客。
- **扫描器**：专门找 `/wp-login.php`、`/.env`、`/phpmyadmin` 这类路径，和内容无关。

UA 可以伪造，所以不能只看 UA。对声称是 Googlebot 的 IP，可以做一次反向解析：

```bash
dig +short -x <IP>
```

如果返回 `crawl-xxx.googlebot.com`，再正向解析这个域名，确认解析结果和原 IP 一致（forward-confirmed reverse DNS）。两步都对得上，才可能是真蜘蛛；一个机房 IP 自称 Googlebot，基本是假的。

但大多数小站没必要做到这么细。更实际的做法是：**不追求精准封禁，先把请求频率压下来。**

原因很简单：这些 IP 会换，封一个 /24 可能只管几天；而 `limit_req` 是按行为限速，不管它换哪个 IP，只要频率超了就会被挡。对一个没有专职运维的站点来说，这比维护一份天天变长的黑名单省事得多。

---

## 四、处理：小站能落地的几招

**第一招：在 Nginx 层限速。**

这是性价比最高的一步，不用改代码，十几行配置：

```nginx
# http 块
limit_req_zone $binary_remote_addr zone=php:10m rate=60r/m;
limit_conn_zone $binary_remote_addr zone=conn:10m;

server {
    # 单个 IP 同时最多 20 个连接
    limit_conn conn 20;

    # 用 [^/]\.php(/|$) 而不是 \.php$，才能匹配 /api.php/posts 这类 PATH_INFO
    location ~ [^/]\.php(/|$) {
        limit_req zone=php burst=20 nodelay;
        limit_req_status 429;

        include fastcgi_params;
        fastcgi_pass unix:/run/php/php8.2-fpm.sock;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
    }
}
```

几个参数的含义：

- `rate=60r/m`：平均每分钟 60 次，也就是每秒 1 次；
- `burst=20`：允许短时突发 20 个请求，避免正常用户翻页时被误伤；
- `nodelay`：突发部分立即处理，不排队；
- `limit_req_status 429`：超限返回 429，而不是默认的 503。

60 次/分钟对正常阅读足够，对按页遍历的脚本又很紧。如果站点后台的 AJAX 比较多，可以适当调高，或者只对 `/api/` 路径限速。

**第二招：把能静态的都静态掉。**

如果首页、列表页、文章页每次都要经过 PHP，那再多的限流也是在给 PHP 擦屁股。

小站最常见的做法是：

- 用 CMS 的静态生成功能，把页面预生成为 HTML；
- 或者加一层 Nginx `proxy_cache` / FastCGI Cache；
- 图片、CSS、JS 设置长缓存，别让它们反复回源。

静态文件由 Nginx 直接返回，不占 PHP 进程，也不查数据库。请求量再大，代价也比动态接口低一个数量级。

**第三招：给蜘蛛立规矩。**

`robots.txt` 挡不住恶意爬虫，但能减少合规蜘蛛对接口和后台的无意义抓取：

```text
User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/
Disallow: /storage/
Disallow: /install.php

Sitemap: https://example.com/sitemap.xml
```

再配一个 `sitemap.xml`，让搜索引擎按图索骥，而不是靠遍历参数发现内容。

**第四招：每天花一分钟看日志。**

不用装 ELK，也不用接第三方统计。写一个小脚本，扔进 cron，每天输出一份 Top 榜：

```bash
#!/usr/bin/env bash
LOG=/var/log/nginx/access.log

echo "== Top IP =="
awk '{print $1}' "$LOG" | sort | uniq -c | sort -rn | head -10

echo "== Top URL =="
awk '{print $7}' "$LOG" | sort | uniq -c | sort -rn | head -10

echo "== Top UA =="
awk -F'"' '{print $6}' "$LOG" | sort | uniq -c | sort -rn | head -10
```

连续看几天，就能发现异常：某个 IP 突然放量、某个 URL 被反复请求、某种 UA 占比异常。等真出事的时候，至少知道该从哪里下手。

**如果还扛不住。**

可以在前面套一层 CDN 或 WAF，把清洗放在边缘。但对小站来说，先把 Nginx 限速、静态化和日志观察做好，往往已经能解决大部分问题。上来就买高防，性价比不一定高。

---

## 五、影云CMS：把统计和防护做进后台

上面的流程走完，网站能恢复正常，但有个问题一直存在：**每次出事都要手动翻日志，太被动了。**

普通小站没有访客统计，也没有限流面板，只能靠 SSH 和 `awk`。如果 CMS 本身自带这些能力，排查成本会低很多。影云CMS 就是按这个思路做的：不接第三方统计，不依赖 Redis，装完后台就有访问统计和爬虫防护。

下面以它为例，看看一个 CMS 要把这些东西做进去，需要哪些表、哪些代码。

**访问统计。**

它有一张 `visit_log` 表，记录每次有效访问：

```sql
CREATE TABLE visit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT,           -- 访问路径
    post_id INTEGER,     -- 文章 ID
    page_type TEXT,      -- home/post/list/page
    referer TEXT,        -- 来源
    ref_host TEXT,       -- 来源域名
    ip_hash TEXT,        -- IP 的 HMAC 哈希
    ua TEXT,             -- User-Agent
    device TEXT,         -- desktop/mobile/tablet/bot
    is_bot INTEGER,      -- 是否蜘蛛
    created_at TEXT
);
```

后台能看到总 PV/UV、今日和昨日对比、访问趋势、热门文章、热门页面、来源站点、设备分布，以及蜘蛛抓取量。

实现上有两个关键点：

**一是 IP 不存明文。** 用 `hash_hmac('sha256', $ip, $secret)` 存哈希，后台只能看到“有多少个访客”，看不到“具体是谁”。普通 SHA-256 对 IPv4 来说输入空间太小，彩虹表能还原，所以加一个站点私钥更稳妥。

**二是 30 分钟去重。** 同一 IP 哈希 + 同一路径，半小时内只记一次，避免刷新刷量。代价是这里的 PV 不是原始请求数，而是“去重后的页面访问”。所以它适合看流量结构，不适合做攻击取证——真要查刷量，还是得看 Nginx 日志。

```php
$ipHash = hash_hmac('sha256', $ip, (string) config('jwt.secret'));

$exists = Database::selectOne(
    "SELECT id FROM visit_log
     WHERE ip_hash = :ip AND path = :path
       AND created_at > datetime('now', 'localtime', '-1800 seconds')",
    ['ip' => $ipHash, 'path' => $path]
);
if ($exists !== null) return;

// 省略了 path、post_id、page_type、referer 等字段的赋值
Database::insert('visit_log', [
    'path' => $path,
    'post_id' => $postId,
    'page_type' => $pageType,
    'referer' => $referer,
    'ref_host' => self::refHost($referer),
    'ip_hash' => $ipHash,
    'ua' => $ua,
    'device' => $device,
    'is_bot' => $isBot ? 1 : 0,
    'created_at' => now(),
]);
```

采集端用 `sendBeacon` 上报，失败静默；文章详情页由服务端渲染时直接记一次，避免禁用 JS 漏计。

**爬虫识别。**

影云CMS 用 UA 做第一层标记，重点不是“封”，而是“先知道”：

```php
private static function isBot(string $ua): bool
{
    if ($ua === '') return false;

    return (bool) preg_match(
        '/bot|crawler|spider|slurp|baiduspider|bytespider|yandex|sogou|360|'
        . 'bingpreview|applebot|semrush|ahrefs|petalbot|headlesschrome/i',
        $ua
    );
}
```

被标记的访问照样入库，只是 `is_bot=1`。这样后台既能看真人流量，也能看蜘蛛抓取强度；如果一开始就把爬虫丢掉，出问题时反而没有证据。

**接口限流。**

真正拦住刷量的是 `AntiBot`。它挂在路由分发之前，只保护匿名可读的公开接口：

```php
private const PUBLIC_PATHS = [
    '/api/posts', '/api/categories', '/api/tags', '/api/pages',
    '/api/comments', '/api/links', '/api/settings', '/api/track',
    '/api/health', '/api/auth/setup-status',
];
```

逻辑是固定窗口计数：一个 IP 一分钟内超过 60 次，就封 10 分钟；封禁期间直接返回 429，并带上 `Retry-After`。

```php
// $limit 来自后台设置，默认 60
if ($row !== null && (int) $row['banned_until'] > $now) {
    self::reject((int) $row['banned_until'] - $now);
}

if ($row === null || $now - (int) $row['window_start'] >= 60) {
    $hits = 1;
    $windowStart = $now;
} else {
    $hits = (int) $row['hits'] + 1;
}

if ($hits > $limit) {
    $banUntil = $now + self::banMinutes() * 60;
    // 写入 banned_until，然后返回 429
    self::reject($banUntil - $now);
}
```

状态存在 `api_throttle` 表里，一个 IP 一行，不保存历史请求。这样限流的写入量和活跃 IP 数相关，而不是和请求数相关，SQLite 也能扛得住。

几个小设计：

- 后台登录态不参与限流，避免编辑器保存文章时被误伤；
- `OPTIONS` 预检不计数；
- 阈值限制在 10–600 次/分钟，封禁时长限制在 1–1440 分钟，防止手误把站点锁死；
- 后台能看到当前封禁列表，也能一键清空。

**这套东西的边界。**

它不是 WAF，也不是高防。几个明显的限制：

- 只按 IP 计数，NAT 后面的多个用户会共享额度；
- 分布式代理池每个 IP 都低于阈值，需要边缘层或行为分析；
- 多实例部署时计数不共享，得把状态放到 Redis 或网关；
- 反向代理后面要配置真实 IP，否则所有请求都算到代理头上。

但对一个个人站或小企业站来说，这套机制的目标不是“挡住所有攻击”，而是**让低成本脚本刷不动，把有限的 PHP 进程留给真人**。

影云CMS 把这些做成了默认能力：后台「访问统计」看数据，「站点设置 → 爬虫防护」调开关、阈值和封禁时长。默认 60 次/分钟、封禁 10 分钟，不需要额外装插件，也不需要维护 Redis。

---

## 六、写在最后

回到开头那次故障：加配置没有解决问题，真正解决问题的是三件事——

1. 去 Nginx 日志里确认“谁在请求”；
2. 用 `limit_req` 把频率压下来，而不是一个个封 IP；
3. 把页面尽量静态化，别让所有请求都打到 PHP。

后来把站点换成了影云CMS，再看后台，蜘蛛抓取量还是会有，偶尔也有几个数据中心 IP 在扫，但 CPU 没有再被打满过。不是它们消失了，而是**每次请求的成本变高了，收益变低了**。

对小站来说，这可能就是最实际的防护思路：不用一开始就上很重的方案，先看清日志，再给请求加一点门槛，最后把能静态化的东西静态化。

如果你不想自己写统计和限流，选一个自带这些能力的 CMS 会省不少事。影云CMS 的做法不一定适合所有场景，但至少说明了一件事：**访问统计和爬虫防护，不应该是大站才配拥有的东西。**
