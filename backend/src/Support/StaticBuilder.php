<?php

/*
 * 影云CMS 2.0 | 基于 PHP + Node.js 的轻量内容管理系统
 * Copyright © 2026 影云网络科技（石家庄）有限公司
 * 开源协议：AGPLv3 License
 * GitHub：https://github.com/sjzyingyunkeji/yinyun-cms
 * 本程序遵循 AGPLv3 协议：公网提供服务、衍生分发时，必须同步开放对应源码；
 * 如有商用授权、定制合作需求，欢迎联系：info@sjzyingyun.cn
 */


declare(strict_types=1);

namespace App\Support;

use App\Controllers\SeoController;
use App\Core\Database;
use App\Support\Theme\ThemeManager;

/**
 * 静态页生成器（零配置部署的核心）
 *
 * 把前台路由预先落成真实文件，因此服务器无需任何 URL 重写规则：
 *   /posts/index.html            列表页
 *   /archive/index.html          归档页
 *   /links/index.html            友链页
 *   /category/<slug>/index.html  分类页
 *   /tag/<slug>/index.html       标签页
 *   /post/<id>/index.html        文章页（含 SEO 元信息与相关文章内链）
 *   /page/<slug>/index.html      独立页面
 *   /sitemap.xml  /robots.txt
 */
final class StaticBuilder
{
    /** @var array<string, string>|null 站点设置缓存 */
    private static ?array $settingsCache = null;

    /**
     * 重建全部静态页
     * @return array{ok:bool, files:int, message:string}
     */
    public static function rebuild(): array
    {
        $public = self::publicDir();
        $shellFile = $public . '/index.html';

        ThemeManager::protectThemesDir();

        if (!is_file($shellFile)) {
            return ['ok' => false, 'files' => 0, 'message' => '未找到当前主题外壳 public/index.html，请先构建主题并执行 theme.php activate'];
        }

        $shell = (string) file_get_contents($shellFile);
        $seo = new SeoController();
        $count = 0;

        $settings = self::settings();
        $siteName = trim((string) ($settings['site_name'] ?? '')) ?: '影云CMS';
        $siteTitle = trim((string) ($settings['site_title'] ?? '')) ?: $siteName;

        // 0) 首页：标题直接取后台「站点标题」，这样静态 HTML 里的标题也是后台配置值
        if (self::write($shellFile, self::shellWithMeta($shell, $siteTitle, trim((string) ($settings['site_description'] ?? '')), '/'))) {
            $count++;
        }

        // 1) 列表类页面（SPA 外壳 + 基础 SEO）；友链为空时不生成友链页
        $listPages = [
            ['posts', '全部文章', '浏览全部文章列表'],
            ['archive', '归档', '按时间归档浏览全部文章'],
        ];
        if (\App\Controllers\LinkController::hasActive()) {
            $listPages[] = ['links', '友链', '友情链接'];
        } else {
            @unlink($public . '/links/index.html');
            @rmdir($public . '/links');
        }
        foreach ($listPages as [$seg, $title, $desc]) {
            if (self::write($public . '/' . $seg . '/index.html', self::shellWithMeta($shell, $title . ' · ' . $siteName, $desc, '/' . $seg))) {
                $count++;
            }
        }

        // 2) 分类 / 标签：地址用 slug（与主流博客一致），标题格式与前端运行时一致
        $categorySlugs = [];
        foreach (Database::select('SELECT id, name, slug FROM categories') as $row) {
            $slug = (string) ($row['slug'] ?? '');
            if ($slug === '' || !preg_match('/^[\p{L}\p{N}\-_]+$/u', $slug)) {
                continue;
            }
            if (self::write(
                $public . '/category/' . $slug . '/index.html',
                self::shellWithMeta($shell, '分类 · ' . $row['name'] . ' · ' . $siteName, '分类：' . $row['name'], '/category/' . $slug . '/')
            )) {
                $categorySlugs[] = $slug;
                $count++;
            }
        }
        self::prune($public . '/category', $categorySlugs);

        $tagSlugs = [];
        foreach (Database::select('SELECT id, name, slug FROM tags') as $row) {
            $slug = (string) ($row['slug'] ?? '');
            if ($slug === '' || !preg_match('/^[\p{L}\p{N}\-_]+$/u', $slug)) {
                continue;
            }
            if (self::write(
                $public . '/tag/' . $slug . '/index.html',
                self::shellWithMeta($shell, '标签 · ' . $row['name'] . ' · ' . $siteName, '标签：' . $row['name'], '/tag/' . $slug . '/')
            )) {
                $tagSlugs[] = $slug;
                $count++;
            }
        }
        self::prune($public . '/tag', $tagSlugs);

        // 3) 文章页（服务端渲染）：目录名用文章 ID，纯 ASCII 数字，无编码风险
        $postIds = [];
        foreach (Database::select("SELECT id FROM posts WHERE status = 'published' ORDER BY id ASC") as $row) {
            $id = (int) $row['id'];
            if ($id <= 0) {
                continue;
            }
            $html = $seo->buildPostPage($id);
            if ($html !== null && self::write($public . '/post/' . $id . '/index.html', $html)) {
                $postIds[] = (string) $id;
                $count++;
            }
        }
        // 转为草稿 / 已删除的旧静态页必须清掉，否则旧链接仍能直接读到内容
        self::prune($public . '/post', $postIds);

        // 4) 独立页面
        $pageSlugs = [];
        foreach (Database::select("SELECT slug FROM pages WHERE status = 'published'") as $row) {
            $slug = (string) ($row['slug'] ?? '');
            if ($slug === '' || !preg_match('/^[\p{L}\p{N}\-_]+$/u', $slug)) {
                continue;
            }
            $html = $seo->buildPagePage($slug);
            if ($html !== null && self::write($public . '/page/' . $slug . '/index.html', $html)) {
                $pageSlugs[] = $slug;
                $count++;
            }
        }
        self::prune($public . '/page', $pageSlugs);

        // 5) 站点地图与 robots
        self::write($public . '/sitemap.xml', $seo->buildSitemapXml());
        self::write($public . '/robots.txt', $seo->buildRobotsTxt());
        $count += 2;

        return ['ok' => true, 'files' => $count, 'message' => '静态页生成完成'];
    }

    /**
     * 写入文件（自动建目录）
     */
    private static function write(string $file, string $content): bool
    {
        $dir = dirname($file);
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            return false;
        }
        return file_put_contents($file, $content) !== false;
    }

    /**
     * 清理本次未再生成的静态目录（文章转草稿、删除、改别名 / 改分类标签别名后的残留）
     *
     * 只处理由静态化生成的安全目录名，且只删其中的 index.html，
     * 目录里还有别的内容时 rmdir 会失败，不会误删用户文件。
     *
     * @param array<int, string> $keepNames
     */
    private static function prune(string $baseDir, array $keepNames): void
    {
        if (!is_dir($baseDir)) {
            return;
        }
        $keep = array_flip($keepNames);
        $entries = scandir($baseDir);
        if ($entries === false) {
            return;
        }
        foreach ($entries as $entry) {
            if ($entry === '.' || $entry === '..' || isset($keep[$entry])) {
                continue;
            }
            $dir = $baseDir . '/' . $entry;
            if (!is_dir($dir) || !preg_match('/^[\p{L}\p{N}\-_]+$/u', $entry)) {
                continue;
            }
            $index = $dir . '/index.html';
            if (is_file($index)) {
                @unlink($index);
            }
            @rmdir($dir);
        }
    }

    /**
     * 给 SPA 外壳注入标题/描述/canonical
     *
     * 注入内容包在 <!--yinyun-seo--> 注释里：重建时会先整段摘掉再重新注入，
     * 因此反复重建（首页外壳会被反复读写）不会累积重复的 title / canonical。
     */
    private static function shellWithMeta(string $shell, string $title, string $description, string $path): string
    {
        $base = self::baseUrl();

        $html = preg_replace('/<!--yinyun-seo-->.*?<!--\/yinyun-seo-->/s', '', $shell) ?? $shell;
        if (strpos($shell, '<!--yinyun-seo-->') === false) {
            // 首次处理：去掉主题外壳自带的 title / description
            $html = preg_replace('/<title>.*?<\/title>/s', '', $html, 1) ?? $html;
            $html = preg_replace('/<meta name="description"[^>]*>/', '', $html, 1) ?? $html;
        }

        $head = '<!--yinyun-seo--><title>' . htmlspecialchars($title, ENT_QUOTES, 'UTF-8') . '</title>';
        if ($description !== '') {
            $head .= '<meta name="description" content="' . htmlspecialchars($description, ENT_QUOTES, 'UTF-8') . '" />';
        }
        $head .= '<link rel="canonical" href="' . htmlspecialchars($base . $path, ENT_QUOTES, 'UTF-8') . '" /><!--/yinyun-seo-->';

        return str_replace('</head>', $head . '</head>', $html);
    }

    /**
     * 站点设置（标题需要跟随后台「站点设置」里的站点名/站点标题）
     * @return array<string, string>
     */
    private static function settings(): array
    {
        if (self::$settingsCache !== null) {
            return self::$settingsCache;
        }
        $map = [];
        foreach (Database::select('SELECT key, value FROM settings') as $row) {
            $map[(string) $row['key']] = (string) $row['value'];
        }
        return self::$settingsCache = $map;
    }

    /**
     * 站点根地址
     */
    private static function baseUrl(): string
    {
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
        $scheme = $https ? 'https' : 'http';

        $host = (string) ($_SERVER['HTTP_X_FORWARDED_HOST'] ?? ($_SERVER['HTTP_HOST'] ?? ''));
        if ($host === '') {
            $appUrl = (string) env('APP_URL', 'http://localhost');
            return rtrim($appUrl, '/');
        }
        $host = preg_replace('/[^A-Za-z0-9\.\-\:\[\]]/', '', $host) ?: 'localhost';
        return $scheme . '://' . $host;
    }

    /**
     * public 目录
     */
    public static function publicDir(): string
    {
        return dirname(__DIR__, 3) . '/public';
    }
}
