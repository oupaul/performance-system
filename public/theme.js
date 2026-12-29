// 深色模式：放在 <head> 先套用，避免畫面先閃一下淺色。未手動切換時跟著系統設定
(() => {
    const root = document.documentElement;
    const system = matchMedia('(prefers-color-scheme: dark)');
    const saved = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
    const current = () => saved() || (system.matches ? 'dark' : 'light');
    const apply = theme => {
        root.dataset.theme = theme;
        document.querySelectorAll('.theme-toggle').forEach(button => {
            button.textContent = theme === 'dark' ? '☀️ 淺色' : '🌙 深色';
        });
    };

    apply(current());
    system.addEventListener('change', () => apply(current()));
    document.addEventListener('DOMContentLoaded', () => apply(current()));
    document.addEventListener('click', event => {
        if (!event.target.closest('.theme-toggle')) return;
        const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('theme', next); } catch { /* 無法儲存時只套用這一次 */ }
        apply(next);
    });
})();
