// ============ HARD FIX: CREATOR RING + INTRO/LANDING + AUTO-SCROLL ============
(function() {
  function applyFix() {
    // 1. ซ่อน歯/ring ทั้งหมดใน creator (ทุก selector ที่อาจเป็นไปได้)
    const hideSelectors = [
      '.creator-frame .bz-ring-img',
      '.creator-frame .bz-ring-logo-img',
      '.creator-frame .portal-ring',
      '.creator-frame .portal',
      '.creator-frame .bz-intro-ring',
      '.creator-frame img[alt*="ring"]',
      '.creator-frame img[src*="ring"]',
      '.creator-frame img[src*="teeth"]',
      '.creator-frame img[src*="frame"]',
      '.creator-frame svg',
      '.creator-frame .frame-bg'
    ];
    hideSelectors.forEach(sel => {
      document.querySelectorAll(sel).forEach(el => {
        el.style.display = 'none';
      });
    });

    // 2. ใน creator-frame ถ้ามี img หลายรูป ให้เหลือแค่รูปแรก
    document.querySelectorAll('.creator-frame').forEach(frame => {
      const imgs = frame.querySelectorAll('img');
      if (imgs.length > 1) {
        imgs.forEach((img, i) => {
          if (i > 0) img.style.display = 'none';
        });
      }
      // บังคับ frame เป็นวงกลม
      frame.style.position = 'relative';
      frame.style.width = '110px';
      frame.style.height = '110px';
      frame.style.margin = '0 auto 12px';
      frame.style.borderRadius = '50%';
      frame.style.overflow = 'hidden';
      frame.style.background = '#1a0a12';
    });

    // 3. ปิด auto-scroll: ลบ event listener ที่เลื่อนหน้า
    // ลบ scroll-behavior smooth
    document.documentElement.style.scrollBehavior = 'auto';
    document.body.style.scrollBehavior = 'auto';
    document.querySelectorAll('*').forEach(el => {
      el.style.scrollBehavior = 'auto';
    });

    // 4. ลบ autofocus + blur input ที่ทำให้ scroll ขึ้น
    const inputs = document.querySelectorAll('textarea, input');
    inputs.forEach(input => {
      input.blur();
      input.removeAttribute('autofocus');
    });

    // 5. บังคับ intro/landing แยกขาด
    const intro = document.querySelector('.bz-intro, #bzIntro');
    const landing = document.querySelector('.landing, #landing');
    const chatApp = document.querySelector('.chat-app, #chatApp');
    if (intro) {
      const isHidden = intro.classList.contains('hidden') || intro.hidden ||
                       intro.getAttribute('hidden') !== null;
      if (isHidden) {
        intro.style.display = 'none';
        intro.style.zIndex = '-1';
      } else {
        intro.style.display = 'flex';
        intro.style.zIndex = '9999';
        if (landing) landing.style.display = 'none';
        if (chatApp) chatApp.style.display = 'none';
      }
    }
  }

  // รันทันที + หลัง DOMContentLoaded + หน่วง 1 วิ
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyFix);
  } else {
    applyFix();
  }
  setTimeout(applyFix, 1000);
  setTimeout(applyFix, 3000);
  setInterval(applyFix, 5000);
})();
