package top.izuna.foliamajor;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Build;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * 系统栏与挖孔：状态栏、底部的手势条 / 导航键照常显示，界面一直画到屏幕的上下边（和系统栏连成一体），
 * 不再在上下各留一条底色。
 *
 * targetSdk 36 强制 edge-to-edge。Capacitor 自带的 SystemBars 在 WebView 140 以下会给 decor 垫 padding，
 * 系统栏那两条于是露出 decor 的底色（第二版的样子：上下各一条和页面不连着的白边 / 黑边），这里在
 * capacitor.config.json 里把它关掉（insetsHandling: disable），自己在 decor 上听 inset：
 * 只给键盘让位；系统栏和挖孔的大小以 dp 写进网页根元素的 CSS 变量 --folia-safe-top / right / bottom / left，
 * 网页自己让（顶上的标题、底下浮着的胶囊）。传下去的 inset 清零：各版本 WebView 的 env(safe-area-inset-*)
 * 行为不一（140 以下有 bug），统一只认这几个变量，不会让两次。
 * 系统栏本身透明；图标深浅仍由网页按主题告诉 {@link #setBarColors}（decor 的底色只在键盘弹起时露出一点）。
 *
 * 「自适应屏幕分辨率」（{@link AdaptiveLayout}）开着时仍按它隐藏系统栏：那是用的人自己选的。
 */
final class PhoneFitCutout {
    private static final String TAG = "FoliaPhoneFitCutout";
    private static final String INSET_LISTENER_TAG = "folia-system-bar-inset-listener";

    /** 最近一次的系统栏 + 挖孔 inset（dp），网页启动时来取（{@link #safeAreaDp}）。 */
    private static final int[] safeDp = new int[4];
    /** 网页要的全屏（横屏播放页）：系统栏藏起来，从边上划一下临时露出。 */
    private static boolean immersive = false;
    /** 最近一次的底部系统栏高度（px），叠在内容上的原生层（Apple Music 窗口）用。 */
    private static int bottomInsetPx = 0;

    /** 系统栏透出来的底色与图标深浅；网页没说之前用启动页的深色。 */
    private static int barColor = 0xFF09090B;
    private static boolean lightBars = false;

    private PhoneFitCutout() {
    }

    /** 启动、回前台、获焦、开关变化时都会调用；重复调用是安全的。 */
    static boolean apply(Activity activity) {
        if (activity == null) {
            return false;
        }
        try {
            Window window = activity.getWindow();
            if (window == null) {
                return false;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams attributes = window.getAttributes();
                attributes.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(attributes);
            }
            WindowCompat.setDecorFitsSystemWindows(window, false);
            // NO_LIMITS 会让系统不再派发系统栏的 inset，留位就做不成了。
            window.clearFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                | WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                // 三键导航时系统会自己加一层半透明的遮罩，颜色就对不上了。
                window.setNavigationBarContrastEnforced(false);
                window.setStatusBarContrastEnforced(false);
            }
            if (immersive) {
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(window, window.getDecorView());
                controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsetsCompat.Type.systemBars());
            } else if (!AdaptiveLayout.isEnabled(activity)) {
                WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(window, window.getDecorView());
                controller.show(WindowInsetsCompat.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_DEFAULT);
            }
            applyBarColors(window);
            installInsetListener(activity);
            return true;
        } catch (Throwable error) {
            Log.w(TAG, "apply system bars failed", error);
            return false;
        }
    }

    /** 网页要全屏（横屏的播放页）或退出全屏；回前台、获焦时 apply 照这个来。 */
    static void setImmersive(Activity activity, boolean hidden) {
        immersive = hidden;
        if (activity == null || activity.getWindow() == null) {
            return;
        }
        if (!hidden && AdaptiveLayout.isEnabled(activity)) {
            // 「自适应屏幕分辨率」本来就藏着系统栏：退出全屏时照它的来。
            return;
        }
        apply(activity);
    }

    /** 网页按主题换系统栏的底色；light 为 true 时图标画成深色（浅色主题）。 */
    static void setBarColors(Activity activity, int color, boolean light) {
        barColor = color;
        lightBars = light;
        if (activity == null || activity.getWindow() == null) {
            return;
        }
        try {
            applyBarColors(activity.getWindow());
        } catch (Throwable error) {
            Log.w(TAG, "apply bar colors failed", error);
        }
    }

    /** 状态栏那一条已经让出来了（decor 或内容根顶上垫着）：叠在内容根里的原生层（Apple Music 窗口）不必再让。 */
    static boolean topInsetApplied(Activity activity) {
        if (activity == null || activity.getWindow() == null) {
            return false;
        }
        View decor = activity.getWindow().getDecorView();
        View content = activity.findViewById(android.R.id.content);
        return (decor != null && decor.getPaddingTop() > 0) || (content != null && content.getPaddingTop() > 0);
    }

    /** 底部系统栏（手势条 / 导航键）的高度，px；界面画到底边时叠在上面的原生层要自己让。 */
    static int bottomInsetPx() {
        return bottomInsetPx;
    }

    /** 上、右、下、左的安全区（dp）。 */
    static int[] safeAreaDp() {
        return safeDp.clone();
    }

    private static void applyBarColors(Window window) {
        View decor = window.getDecorView();
        if (decor == null) {
            return;
        }
        decor.setBackgroundColor(barColor);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
        controller.setAppearanceLightStatusBars(lightBars);
        controller.setAppearanceLightNavigationBars(lightBars);
    }

    /**
     * decor 上听 inset：只给键盘垫底；系统栏和挖孔写进网页的 CSS 变量（dp），然后把它们清零往下传。
     * 原来垫在内容根上的 padding（第二版）一并撤掉。
     */
    private static void installInsetListener(Activity activity) {
        final View decor = activity.getWindow().getDecorView();
        View content = activity.findViewById(android.R.id.content);
        if (content != null && content.getTag(INSET_LISTENER_TAG.hashCode()) != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, null);
            content.setTag(INSET_LISTENER_TAG.hashCode(), null);
            content.setPadding(0, 0, 0, 0);
        }
        if (decor.getTag(INSET_LISTENER_TAG.hashCode()) == null) {
            decor.setTag(INSET_LISTENER_TAG.hashCode(), Boolean.TRUE);
            final float density = activity.getResources().getDisplayMetrics().density;
            ViewCompat.setOnApplyWindowInsetsListener(decor, (view, insets) -> {
                androidx.core.graphics.Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                androidx.core.graphics.Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                boolean keyboard = insets.isVisible(WindowInsetsCompat.Type.ime());
                view.setPadding(0, 0, 0, keyboard ? ime.bottom : 0);
                bottomInsetPx = bars.bottom;
                int[] next = {
                    Math.round(bars.top / density),
                    Math.round(bars.right / density),
                    keyboard ? 0 : Math.round(bars.bottom / density),
                    Math.round(bars.left / density),
                };
                if (!java.util.Arrays.equals(next, safeDp)) {
                    System.arraycopy(next, 0, safeDp, 0, 4);
                    pushSafeArea(decor);
                }
                return new WindowInsetsCompat.Builder(insets)
                    .setInsets(WindowInsetsCompat.Type.systemBars(), androidx.core.graphics.Insets.NONE)
                    .setInsets(WindowInsetsCompat.Type.displayCutout(), androidx.core.graphics.Insets.NONE)
                    .build();
            });
        }
        ViewCompat.requestApplyInsets(decor);
        pushSafeArea(decor);
    }

    /** 把安全区写进网页根元素（页面还没加载时写不进去：网页启动时会自己来取一次）。 */
    private static void pushSafeArea(View decor) {
        WebView webView = findWebView(decor);
        if (webView == null) {
            return;
        }
        String script = String.format(
            java.util.Locale.US,
            "(function(){try{var s=document.documentElement.style;"
                + "s.setProperty('--folia-safe-top','%dpx');s.setProperty('--folia-safe-right','%dpx');"
                + "s.setProperty('--folia-safe-bottom','%dpx');s.setProperty('--folia-safe-left','%dpx');"
                + "window.dispatchEvent(new Event('folia-safe-area'));}catch(e){}})();",
            safeDp[0], safeDp[1], safeDp[2], safeDp[3]
        );
        webView.post(() -> webView.evaluateJavascript(script, null));
    }

    /** 挖孔现场，供诊断报告导出。字段固定为英文。 */
    static JSONObject describe(Activity activity) {
        JSONObject result = new JSONObject();
        try {
            result.put("sdk", Build.VERSION.SDK_INT);
            View decor = activity == null || activity.getWindow() == null
                ? null
                : activity.getWindow().getDecorView();
            if (decor == null) {
                result.put("available", false);
                return result;
            }
            result.put("available", true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                result.put(
                    "layoutInDisplayCutoutMode",
                    activity.getWindow().getAttributes().layoutInDisplayCutoutMode
                );
                WindowInsets insets = decor.getRootWindowInsets();
                DisplayCutout cutout = insets == null ? null : insets.getDisplayCutout();
                result.put("hasCutout", cutout != null);
                if (cutout != null) {
                    result.put(
                        "safeInsets",
                        rect(cutout.getSafeInsetLeft(), cutout.getSafeInsetTop(),
                            cutout.getSafeInsetRight(), cutout.getSafeInsetBottom())
                    );
                    JSONArray rects = new JSONArray();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        List<Rect> bounding = cutout.getBoundingRects();
                        if (bounding != null) {
                            for (Rect rect : bounding) {
                                rects.put(rect(rect.left, rect.top, rect.right, rect.bottom));
                            }
                        }
                    }
                    result.put("boundingRects", rects);
                }
            }
            // 高度对比：decor 与 WebView 的差值就是还残留的顶部/底部空白。
            android.util.DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
            result.put("screenHeightPx", metrics.heightPixels);
            result.put("decorHeightPx", decor.getHeight());
            View content = decor.findViewById(android.R.id.content);
            result.put("contentHeightPx", content == null ? -1 : content.getHeight());
            WebView webView = findWebView(decor);
            if (webView != null) {
                result.put("webViewHeightPx", webView.getHeight());
                result.put("webViewPaddingTopPx", webView.getPaddingTop());
            }
            if (content != null) {
                result.put("contentPaddingTopPx", content.getPaddingTop());
            }
            result.put(
                "decorPaddingTopPx",
                decor.getPaddingTop()
            );
            android.graphics.Rect windowFrame = new android.graphics.Rect();
            decor.getWindowVisibleDisplayFrame(windowFrame);
            result.put("visibleFrame", rect(windowFrame.left, windowFrame.top, windowFrame.right, windowFrame.bottom));
        } catch (Throwable error) {
            Log.w(TAG, "describe cutout failed", error);
        }
        return result;
    }

    /** 递归找到 WebView，用于诊断它的高度/padding 是否被 inset 顶下来。 */
    private static WebView findWebView(View view) {
        if (view instanceof WebView) {
            return (WebView) view;
        }
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int index = 0; index < group.getChildCount(); index += 1) {
                WebView found = findWebView(group.getChildAt(index));
                if (found != null) {
                    return found;
                }
            }
        }
        return null;
    }

    private static JSONObject rect(int left, int top, int right, int bottom) throws Exception {
        JSONObject rect = new JSONObject();
        rect.put("left", left);
        rect.put("top", top);
        rect.put("right", right);
        rect.put("bottom", bottom);
        return rect;
    }
}
