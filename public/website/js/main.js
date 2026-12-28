const PRODUCTS = [
      // FARM FREEZ (25)
      { id: 'ff_broccoli', brand: 'farmfreez', type: 'vegetables', ar: 'بروكلي مجمد', en: 'Frozen Broccoli', img: 'assets/images/ff_broccoli_1.webp?v=4', descAr: 'زهرات بروكلي خضراء طازجة مجمدة فردياً للحفاظ على القرمشة والقيمة الغذائية.', descEn: 'Fresh green broccoli florets individually quick frozen to lock in crunch and nutrients.' },
      { id: 'ff_strawberry', brand: 'farmfreez', type: 'fruits', ar: 'فراولة مجمدة', en: 'Frozen Strawberry', img: 'assets/images/ff_strawberry.webp?v=4', descAr: 'حبات فراولة مصرية كاملة ناضجة وحلوة المذاق، مثالية للعصائر والحلويات.', descEn: 'Whole ripe Egyptian strawberries, naturally sweet and ideal for smoothies and desserts.' },
      { id: 'ff_mango', brand: 'farmfreez', type: 'fruits', ar: 'مانجو مجمدة', en: 'Frozen Mango', img: 'assets/images/ff_mango.webp?v=4', descAr: 'قطع مانجو فاخرة غنية بالنكهة الاستوائية الطبيعية بدون سكر مضاف.', descEn: 'Premium tropical mango chunks packed at peak ripeness with zero added sugar.' },
      { id: 'ff_pomegranate', brand: 'farmfreez', type: 'fruits', ar: 'رمان مجمد', en: 'Frozen Pomegranate', img: 'assets/images/ff_pomegranate.webp?v=4', descAr: 'حبات رمان ياقوتية جاهزة للاستخدام المباشر وغنية بمضادات الأكسدة.', descEn: 'Ruby-red pomegranate arils ready to serve and packed with natural antioxidants.' },
      { id: 'ff_mixed_berries', brand: 'farmfreez', type: 'fruits', ar: 'توت مشكل مجمد', en: 'Frozen Mixed Berries', img: 'assets/images/ff_mixed_berries.webp?v=4', descAr: 'مزيج فاخر من التوت البري والأحمر والأسود المجمد فور الحصاد.', descEn: 'A vibrant blend of handpicked berries quick-frozen right after harvest.' },
      { id: 'ff_apricots', brand: 'farmfreez', type: 'fruits', ar: 'مشمش مجمد', en: 'Frozen Apricots', img: 'assets/images/ff_frozen_apricots.webp?v=4', descAr: 'أنصاف مشمش ذهبي طبيعي بنكهة موسمية غنية طوال العام.', descEn: 'Golden apricot halves preserving peak summer sweetness all year round.' },
      { id: 'ff_artichoke', brand: 'farmfreez', type: 'vegetables', ar: 'خرشوف مجمد', en: 'Frozen Artichoke', img: 'assets/images/ff_artichoke_1.webp?v=4', descAr: 'قلوب خرشوف منتقاة ومنظفة بعناية فائقة وجاهزة للطهي السريع.', descEn: 'Carefully trimmed artichoke bottoms ready for gourmet cooking.' },
      { id: 'ff_cauliflower', brand: 'farmfreez', type: 'vegetables', ar: 'قرنبيط مجمد', en: 'Frozen Cauliflower', img: 'assets/images/ff_cauliflower_1.webp?v=4', descAr: 'زهرات قرنبيط ناصعة البياض ومجمدة بتقنية IQF عالية الجودة.', descEn: 'Snow-white cauliflower florets frozen individually for firm texture.' },
      { id: 'ff_molokhia_leaves', brand: 'farmfreez', type: 'greens', ar: 'ملوخية ورق مجمدة', en: 'Frozen Molokhia Leaves', img: 'assets/images/ff_molokya_leaves.webp?v=4', descAr: 'أوراق ملوخية خضراء كاملة مغسولة ومنقاة بعناية لتحضير أشهى الأطباق.', descEn: 'Whole tender green molokhia leaves cleaned and quick-frozen.' },
      { id: 'ff_molokhia_minced', brand: 'farmfreez', type: 'greens', ar: 'ملوخية مفرومة', en: 'Minced Molokhia', img: 'assets/images/ff_minced_molokhoia.webp?v=4', descAr: 'ملوخية مفرومة ناعمة بطعم البيت الأصيل وسريعة التحضير.', descEn: 'Finely minced molokhia delivering authentic home-style flavor in minutes.' },
      { id: 'ff_spinach', brand: 'farmfreez', type: 'greens', ar: 'سبانخ مجمدة', en: 'Frozen Spinach', img: 'assets/images/ff_spanich.webp?v=4', descAr: 'أوراق سبانخ طازجة غنية بالحديد والفيتامينات ومقطعة وجاهزة للطهي.', descEn: 'Iron-rich chopped green spinach leaves locked in at peak freshness.' },
      { id: 'ff_green_peas', brand: 'farmfreez', type: 'greens', ar: 'بسلة خضراء', en: 'Frozen Green Peas', img: 'assets/images/ff_green_peas.webp?v=4', descAr: 'حبات بسلة خضراء حلوة وطرية منفصلة تماماً بفضل التجميد السريع.', descEn: 'Sweet, tender green peas frozen individually with zero clumping.' },
      { id: 'ff_peas_carrots', brand: 'farmfreez', type: 'vegetables', ar: 'بسلة بالجزر', en: 'Peas & Carrots', img: 'assets/images/ff_peas_and_carrots.webp?v=4', descAr: 'توليفة متوازنة من البسلة الخضراء ومكعبات الجزر الطازج.', descEn: 'A balanced mix of sweet green peas and crisp diced carrots.' },
      { id: 'ff_mix_veg', brand: 'farmfreez', type: 'vegetables', ar: 'خضار مشكل', en: 'Mixed Vegetables', img: 'assets/images/ff_mix_vegetables_2.webp?v=4', descAr: 'تشكيلة غنية من الخضروات المقطعة للشوربة والطواجن والأطباق الجانبية.', descEn: 'A colorful garden medley ideal for soups, stews, and stir-fries.' },
      { id: 'ff_cut_green_beans', brand: 'farmfreez', type: 'vegetables', ar: 'فاصوليا خضراء مقطعة', en: 'Cut Green Beans', img: 'assets/images/ff_cut_green_peas.webp?v=4', descAr: 'فاصوليا خضراء طرية مقطعة بأحجام متساوية ولون أخضر زاهٍ.', descEn: 'Uniformly cut tender green beans with vibrant natural color.' },
      { id: 'ff_okra_zero', brand: 'farmfreez', type: 'vegetables', ar: 'بامية زيرو', en: 'Okra Zero', img: 'assets/images/ff_okra_zero.webp?v=4', descAr: 'أصغر وأرقى أحجام البامية المصرية المختارة حبة بحبة.', descEn: 'Ultra-small, tender Zero-grade Egyptian okra selected with precision.' },
      { id: 'ff_okra_extra', brand: 'farmfreez', type: 'vegetables', ar: 'بامية إكسترا', en: 'Okra Extra', img: 'assets/images/ff_okra_extra.webp?v=4', descAr: 'بامية إكسترا فاخرة بقوام متماسك وطعم طبيعي مميز.', descEn: 'Extra-grade okra with firm texture and authentic fresh taste.' },
      { id: 'ff_okra_fine', brand: 'farmfreez', type: 'vegetables', ar: 'بامية فاين', en: 'Okra Fine', img: 'assets/images/ff_okra_fine.webp?v=4', descAr: 'بامية فاين عالية الجودة مقمعة ونظيفة وجاهزة للطبخ المباشر.', descEn: 'Fine-grade trimmed okra, clean and ready for immediate cooking.' },
      { id: 'ff_okra_one', brand: 'farmfreez', type: 'vegetables', ar: 'بامية نمرة واحد', en: 'Okra Grade One', img: 'assets/images/ff_okra_one.webp?v=4', descAr: 'بامية نمرة 1 متناسقة الحجم ومثالية للطواجن العائلية.', descEn: 'Grade-one uniformly sized okra ideal for traditional stews.' },
      { id: 'ff_broad_beans', brand: 'farmfreez', type: 'greens', ar: 'فول أخضر مقشر', en: 'Peeled Broad Beans', img: 'assets/images/ff_broad_beans.webp?v=4', descAr: 'فول أخضر مقشر بعناية ومجمد فوراً ليحافظ على طراوته.', descEn: 'Carefully peeled broad beans quick-frozen for rich flavor.' },
      { id: 'ff_green_broad_beans', brand: 'farmfreez', type: 'greens', ar: 'فول أخضر', en: 'Green Broad Beans', img: 'assets/images/ff_green_broad_beans.webp?v=4', descAr: 'فول أخضر كامل طبيعي 100% غني بالبروتين النباتي.', descEn: 'Whole green broad beans naturally rich in plant protein.' },
      { id: 'ff_colocasia', brand: 'farmfreez', type: 'vegetables', ar: 'قلقاس مجمد', en: 'Frozen Colocasia (Taro)', img: 'assets/images/ff_colocasia_1.webp?v=4', descAr: 'مكعبات قلقاس مقشرة ومنظفة وجاهزة للطهي دون مجهود.', descEn: 'Peeled and diced colocasia cubes ready for effortless traditional dishes.' },
      { id: 'ff_sweetcorn', brand: 'farmfreez', type: 'vegetables', ar: 'ذرة حلوة مجمدة', en: 'Frozen Sweetcorn', img: 'assets/images/ff_sweetcorn.webp?v=4', descAr: 'حبات ذرة صفراء حلوة ومقرمشة مثالية للسلطات والبيتزا.', descEn: 'Golden crisp sweetcorn kernels perfect for salads and sides.' },
      { id: 'ff_garlic', brand: 'farmfreez', type: 'vegetables', ar: 'ثوم مجمد', en: 'Frozen Garlic', img: 'assets/images/ff_garlic.webp?v=4', descAr: 'فصوص ثوم طبيعي مقشر ومجمد برائحته ونكهته القوية.', descEn: 'Peeled natural garlic cloves preserving full aroma and pungency.' },
      { id: 'ff_onion', brand: 'farmfreez', type: 'vegetables', ar: 'بصل مجمد', en: 'Frozen Onion', img: 'assets/images/ff_onion.webp?v=4', descAr: 'بصل مقطع جاهز للاستخدام المباشر يوفر الوقت في المطبخ.', descEn: 'Pre-cut frozen onions offering convenience with authentic flavor.' },

      // ACS (13)
      { id: 'acs_broccoli', brand: 'acs', type: 'vegetables', ar: 'بروكلي مجمد ACS', en: 'ACS Frozen Broccoli', img: 'assets/images/acs_broccoli.webp?v=4', descAr: 'زهرات بروكلي مختارة بعناية تحت علامة ACS Premium Quality بتقنية IQF.', descEn: 'Selected broccoli florets under ACS Premium Quality with IQF -18°C.' },
      { id: 'acs_cauliflower', brand: 'acs', type: 'vegetables', ar: 'قرنبيط مجمد ACS', en: 'ACS Frozen Cauliflower', img: 'assets/images/acs_cauliflower.webp?v=4', descAr: 'زهرات قرنبيط فاخرة مجمدة فور الحصاد للحفاظ على اللون والقوام.', descEn: 'Premium cauliflower florets flash-frozen to preserve color and firmness.' },
      { id: 'acs_artichoke', brand: 'acs', type: 'vegetables', ar: 'خرشوف مجمد ACS', en: 'ACS Frozen Artichoke', img: 'assets/images/acs_frozen_artichoke_back_1.webp?v=4', descAr: 'قلوب خرشوف فاخرة للتصدير بمعايير ACS العالمية للجودة.', descEn: 'Export-grade artichoke bottoms packed to ACS international quality standards.' },
      { id: 'acs_strawberry', brand: 'acs', type: 'fruits', ar: 'فراولة مجمدة ACS', en: 'ACS Frozen Strawberry', img: 'assets/images/acs_frozen_strawberry.webp?v=4', descAr: 'فراولة كاملة ناضجة وطبيعية 100% بتغليف ACS الفاخر.', descEn: '100% natural ripe whole strawberries in ACS Premium Quality packaging.' },
      { id: 'acs_molokhia', brand: 'acs', type: 'greens', ar: 'ملوخية ورق ACS', en: 'ACS Molokhia Leaves', img: 'assets/images/acs_frozen_molokhia_leaves.webp?v=4', descAr: 'أوراق ملوخية خضراء كاملة منتقاة بعناية من أفضل المزارع.', descEn: 'Hand-selected whole green molokhia leaves from certified farms.' },
      { id: 'acs_spinach', brand: 'acs', type: 'greens', ar: 'سبانخ مقطعة ACS', en: 'ACS Chopped Spinach', img: 'assets/images/acs_frozen_chopped_spinach_1.webp?v=4', descAr: 'سبانخ خضراء مقطعة ومجمدة سريعاً للاحتفاظ بكامل قيمتها الغذائية.', descEn: 'Quick-frozen chopped spinach retaining rich natural nutrients.' },
      { id: 'acs_green_peas', brand: 'acs', type: 'greens', ar: 'بسلة خضراء ACS', en: 'ACS Green Peas', img: 'assets/images/acs_frozen_green_peas.webp?v=4', descAr: 'بسلة خضراء طازجة وحلوة المذاق مجمدة فردياً عند -18°C.', descEn: 'Sweet green peas individually quick frozen at -18°C.' },
      { id: 'acs_mixed_veg', brand: 'acs', type: 'vegetables', ar: 'خضار مشكل ACS', en: 'ACS Mixed Vegetables', img: 'assets/images/acs_frozen_mixed_vegetables_1.webp?v=4', descAr: 'تشكيلة خضروات فاخرة متوازنة ومجهزة للطهي الفوري.', descEn: 'Premium balanced vegetable medley ready for instant cooking.' },
      { id: 'acs_cut_green_beans', brand: 'acs', type: 'vegetables', ar: 'فاصوليا خضراء ACS', en: 'ACS Cut Green Beans', img: 'assets/images/acs_frozen_cut_green_beans.webp?v=4', descAr: 'فاصوليا خضراء مقطعة بنضارة الحقل وطعم طبيعي 100%.', descEn: 'Crisp cut green beans with field-fresh flavor and 100% purity.' },
      { id: 'acs_okra_zero', brand: 'acs', type: 'vegetables', ar: 'بامية زيرو ACS', en: 'ACS Okra Zero', img: 'assets/images/acs_frozen_okra_zero_1.webp?v=4', descAr: 'بامية زيرو صغيرة الحجم فائقة الطراوة تحت علامة ACS.', descEn: 'Ultra-tender small Zero okra packed under ACS Premium Quality.' },
      { id: 'acs_okra_extra', brand: 'acs', type: 'vegetables', ar: 'بامية إكسترا ACS', en: 'ACS Okra Extra', img: 'assets/images/acs_frozen_okra_extra.webp?v=4', descAr: 'بامية إكسترا منتقاة بعناية للتصدير والاستهلاك الفاخر.', descEn: 'Carefully graded Extra okra for export and gourmet kitchens.' },
      { id: 'acs_green_broad', brand: 'acs', type: 'greens', ar: 'فول أخضر ACS', en: 'ACS Green Broad Beans', img: 'assets/images/acs_frozen_green_broad_beans.webp?v=4', descAr: 'فول أخضر كامل عالي الجودة مجمد فور الحصاد.', descEn: 'High-quality whole green broad beans frozen right after harvest.' },
      { id: 'acs_peeled_broad', brand: 'acs', type: 'greens', ar: 'فول مقشر ACS', en: 'ACS Peeled Broad Beans', img: 'assets/images/acs_frozen_peeled_broad_beans.webp?v=4', descAr: 'فول أخضر مقشر وجاهز للطبخ المباشر بمعايير ACS.', descEn: 'Ready-to-cook peeled broad beans meeting ACS export standards.' }
    ];


    const CERTIFICATES = [
      { id: 'fda', code: 'FDA Reg: 15187020712', ar: 'شهادة التسجيل في هيئة الغذاء والدواء الأمريكية (U.S. FDA)', en: 'U.S. FDA Certificate of Registration (2026)', validAr: 'سارية حتى 31 ديسمبر 2026', validEn: 'Valid until Dec 31, 2026', img: 'assets/images/cert_fda.webp' },
      { id: 'brcgs', code: 'BRCGS Issue 9 • Grade A', ar: 'شهادة BRCGS العالمية لسلامة الغذاء (تقدير A)', en: 'BRCGS Global Standard for Food Safety (Issue 9 - Grade A)', validAr: 'رقم التسجيل BRC 0754/01 • حتى يناير 2027', validEn: 'Reg. BRC 0754/01 • Valid until Jan 1, 2027', img: 'assets/images/cert_brcgs.webp' },
      { id: 'fsma', code: 'BRCGS Module 13 • FSMA', ar: 'شهادة مطابقة متطلبات FSMA الأمريكية للأغذية', en: 'BRCGS Module 13 — Meeting FSMA Requirements', validAr: 'رقم الإصدار BRC 0754/01 • حتى يناير 2027', validEn: 'Issue BRC 0754/01 • Valid until Jan 1, 2027', img: 'assets/images/cert_fsma.webp' },
      { id: 'iso22000', code: 'ISO 22000:2018', ar: 'شهادة نظام إدارة سلامة الغذاء ISO 22000:2018', en: 'ISO 22000:2018 Food Safety Management System', validAr: 'رقم التسجيل EGY151FSMS • حتى ديسمبر 2028', validEn: 'Reg. EGY151FSMS • Expiry Dec 23, 2028', img: 'assets/images/cert_iso22000.webp' },
      { id: 'iso9001', code: 'ISO 9001:2015', ar: 'شهادة نظام إدارة الجودة ISO 9001:2015', en: 'ISO 9001:2015 Quality Management System', validAr: 'رقم التسجيل EGY562QMS • حتى ديسمبر 2028', validEn: 'Reg. EGY562QMS • Expiry Dec 23, 2028', img: 'assets/images/cert_iso9001.webp' },
      { id: 'iso14001', code: 'ISO 14001:2015', ar: 'شهادة نظام الإدارة البيئية ISO 14001:2015', en: 'ISO 14001:2015 Environmental Management System', validAr: 'رقم التسجيل EGY216EMS • حتى ديسمبر 2028', validEn: 'Reg. EGY216EMS • Expiry Dec 23, 2028', img: 'assets/images/cert_iso14001.webp' },
      { id: 'haccp', code: 'HACCP 037', ar: 'شهادة نظام تحليل المخاطر ونقاط التحكم الحرجة HACCP', en: 'HACCP Food Safety Compliance Certificate', validAr: 'رقم التسجيل HACCP 037 • حتى ديسمبر 2028', validEn: 'Reg. HACCP 037 • Expiry Dec 23, 2028', img: 'assets/images/cert_haccp.webp' }
    ];

    const COMPARE_PAIRS = [
      { key: 'broccoli', ar: 'بروكلي', en: 'Broccoli', ff: 'ff_broccoli', acs: 'acs_broccoli', cmpFf: 'assets/images/cmp_ff_broccoli.webp', cmpAcs: 'assets/images/cmp_acs_broccoli.webp' },
      { key: 'strawberry', ar: 'فراولة', en: 'Strawberry', ff: 'ff_strawberry', acs: 'acs_strawberry', cmpFf: 'assets/images/cmp_ff_strawberry.webp', cmpAcs: 'assets/images/cmp_acs_strawberry.webp' },
      { key: 'artichoke', ar: 'خرشوف', en: 'Artichoke', ff: 'ff_artichoke', acs: 'acs_artichoke', cmpFf: 'assets/images/cmp_ff_artichoke.webp', cmpAcs: 'assets/images/cmp_acs_artichoke.webp' },
      { key: 'molokhia', ar: 'ملوخية ورق', en: 'Molokhia', ff: 'ff_molokhia_leaves', acs: 'acs_molokhia', cmpFf: 'assets/images/cmp_ff_molokhia.webp', cmpAcs: 'assets/images/cmp_acs_molokhia.webp' },
      { key: 'peas', ar: 'بسلة خضراء', en: 'Green Peas', ff: 'ff_green_peas', acs: 'acs_green_peas', cmpFf: 'assets/images/cmp_ff_peas.webp', cmpAcs: 'assets/images/cmp_acs_peas.webp' },
      { key: 'okra', ar: 'بامية إكسترا', en: 'Okra Extra', ff: 'ff_okra_extra', acs: 'acs_okra_extra', cmpFf: 'assets/images/cmp_ff_okra.webp', cmpAcs: 'assets/images/cmp_acs_okra.webp' },
      { key: 'spinach', ar: 'سبانخ', en: 'Spinach', ff: 'ff_spinach', acs: 'acs_spinach', cmpFf: 'assets/images/cmp_ff_spinach.webp', cmpAcs: 'assets/images/cmp_acs_spinach.webp' },
      { key: 'cauliflower', ar: 'قرنبيط', en: 'Cauliflower', ff: 'ff_cauliflower', acs: 'acs_cauliflower', cmpFf: 'assets/images/cmp_ff_cauliflower.webp', cmpAcs: 'assets/images/cmp_acs_cauliflower.webp' }
    ];

    const I18N = {
      ar: {
        nav_home: 'الرئيسية', nav_stage: 'المسرح ثلاثي الأبعاد', nav_compare: 'مقارنة العلامتين',
        nav_catalog: 'معرض المنتجات', nav_iqf: 'تقنية IQF', nav_contact: 'تواصل معنا',
        btn_rfq: 'طلب تسعير', hero_chip: 'الشركة العربية للتبريد والتعبئة',
        hero_t1: 'نحفظ طزاجة الطبيعة', hero_t2: 'بتجربة عرض من وحي الخيال',
        hero_desc: 'أجود الخضروات والفواكه المصرية المجمدة بتقنية التجميد الفردي السريع (IQF) تحت علامتينا الرائدتين FARM FREEZ و ACS — طبيعية 100% ومعدة للأسواق المحلية والتصدير العالمي.',
        aura_all: '✨ العرض الشامل', cta_stage: '🚀 استكشف المسرح ثلاثي الأبعاد', cta_catalog: '🧊 تصفح جميع المنتجات (38)',
        stat_products: 'منتجاً مجمداً', stat_iqf: 'تجميد IQF فوري', stat_natural: 'طبيعي بدون إضافات', stat_weight: 'عبوات قياسية للتصدير',
        badge_fresh: 'طزاجة محفوظة لحظة الحصاد', badge_dual: 'علامتان رائدتان', badge_click: 'اضغط للمعاينة بالعدسة',
        stage_kicker: 'تجربة بصرية ثلاثية الأبعاد', stage_title: 'المسرح المداري لعرض المنتجات',
        stage_sub: 'اسحب يميناً ويساراً أو استخدم الأزرار للتنقل بين عبوات Farm Freez و ACS في فضاء ثلاثي الأبعاد، واضغط على العبوة الوسطى لفحصها بالعدسة المكبرة.',
        f_all: 'الكل', btn_orbit_on: '⏸ إيقاف الدوران التلقائي', btn_orbit_off: '▶ تشغيل الدوران التلقائي',
        btn_prev: 'السابق', btn_next: 'التالي', btn_inspect: '🔍 فحص بالعدسة المكبرة',
        cmp_kicker: 'ستارة المقارنة التفاعلية', cmp_title: 'قارن بين تصميم عبوات Farm Freez و ACS',
        cmp_desc: 'اسحب الشعاع الجليدي يميناً ويساراً لمقارنة هوية التغليف لنفس المنتج بين علامة Farm Freez الحيوية وعلامة ACS Premium Quality الفاخرة.',
        cmp_view_ff: 'تفاصيل Farm Freez', cmp_view_acs: 'تفاصيل ACS',
        cat_kicker: 'كتالوج الشركة الكامل', cat_title: 'معرض الزجاج المجسم لجميع المنتجات',
        cat_sub: 'حرك المؤشر فوق أي بطاقة للاستمتاع بتأثير الميل ثلاثي الأبعاد والانعكاس الجليدي، وابحث أو صفّ حسب العلامة والتصنيف.',
        cat_all_brands: 'الكل (38)', type_all: 'كل الأصناف', type_veg: '🥦 خضروات', type_fruit: '🍓 فواكه', type_greens: '🌿 ورقيات وبقوليات',
        btn_wide_grid: '⊞ عرض واسع', btn_compact_grid: '▦ عرض مدمج',
        iqf_kicker: 'محاكي التبريد الذكي', iqf_title: 'اختبر تقنية التجميد الفردي السريع IQF',
        iqf_desc: 'حرك مؤشر درجة الحرارة من حرارة المزرعة حتى -18°C وشاهد كيف تحفظ الشركة العربية للتبريد والتعبئة القيمة الغذائية ونضارة كل ثمرة بشكل منفصل.',
        m_nutrients: 'حفظ الفيتامينات', m_shelf: 'مدة الصلاحية', m_clump: 'تكتل الثمار',
        st1_t: 'الحصاد في ذروة النضج', st1_d: 'اختيار أجود المحاصيل المصرية الطازجة من المزارع المعتمدة مباشرة.',
        st2_t: 'الفرز والغسيل الآلي', st2_d: 'تنقية وفرز دقيق وتجهيز صحي وفق أعلى معايير سلامة الغذاء.',
        st3_t: 'نفق التجميد الفردي IQF', st3_d: 'تجميد فوري عند -18°C يحافظ على بنية الخلايا والطعم الطبيعي.',
        st4_t: 'التعبئة والتصدير العالمي', st4_d: 'تغليف محكم بعبوات Farm Freez و ACS وجاهزية لشحن الحاويات.',
        cnt_kicker: 'شراكات التصدير والجملة', cnt_title: 'تواصل مع الشركة العربية للتبريد والتعبئة',
        cnt_desc: 'سواء كنت موزعاً محلياً، سلسلة سوبرماركت، أو مستورداً دولياً — فريقنا جاهز لتلبية طلباتك من منتجات Farm Freez و ACS أو التعاقد على التعبئة الخاصة.',
        cnt_company: 'الشركة العربية للتبريد والتعبئة', cnt_brands: 'العلامات التجارية المتاحة', cnt_export: 'جاهزية التصدير',
        cnt_export_sub: 'شحن مبرد -18°C لجميع الأسواق العربية والعالمية',
        lbl_name: 'الاسم الكامل', lbl_company: 'اسم الشركة / المؤسسة', lbl_email: 'البريد الإلكتروني',
        lbl_interest: 'العلامة المطلوبة', lbl_msg: 'تفاصيل الطلب والكميات', btn_send: 'إرسال طلب التصدير والتسعير',
        footer_copy: '© 2026 الشركة العربية للتبريد والتعبئة (Al Arabia Co. for Cooling & Packing) — Farm Freez & ACS. جميع الحقوق محفوظة.',
        loupe_hint: '🔍 حرك المؤشر فوق العبوة لتفعيل العدسة المكبرة الحية (2.2x)',
        sp_tech: 'تقنية التجميد', sp_weight: 'الأوزان المتاحة', sp_purity: 'النقاء', sp_nat: '100% طبيعي', sp_shelf: 'الصلاحية', sp_months: '18 - 24 شهراً',
        sp_carton_title: '📦 مواصفات التعبئة والكراتين',
        sp_c400_bags: '20 كيس / كرتونة', sp_c400_wt: 'وزن الكرتونة: 8 كجم',
        sp_c1k_bags: '10 أكياس / كرتونة', sp_c1k_wt: 'وزن الكرتونة: 10 كجم',
        sp_c25k_bags: '4 أكياس / كرتونة', sp_c25k_wt: 'وزن الكرتونة: 10 كجم',
        btn_add_rfq: '+ أضف لطلب التسعير', rfq_title: '📦 سلة طلب التسعير',
        rfq_sub: 'اختر الأصناف والوزن المطلوب (400g / 1kg / 2.5kg) لإرسال طلب عرض سعر فوري.',
        nav_certs: 'الشهادات', cert_kicker: 'الجودة المعتمدة عالمياً',
        cert_title: 'شهادات الجودة وسلامة الغذاء الدولية',
        cert_sub: 'الشركة العربية للتبريد والتعبئة معتمدة بأعلى شهادات سلامة الغذاء والجودة العالمية للتصدير إلى أوروبا وأمريكا والأسواق العربية. اضغط على أي شهادة لعرضها بالحجم الكامل.',
        cnt_phone_lbl: 'تواصلوا معنا لأي استفسارات', cnt_email_lbl: 'البريد الإلكتروني الرسمي والتصدير',
        cnt_addr_lbl: 'المصنع والإدارة',
        cnt_addr_val: 'المصنع: الكيلو 19 طريق القاهرة بلبيس الصحراوي (بجوار كريازي)، الشرقية • الإدارة: 13 عمارات المروة، كلية البنات، مصر الجديدة، القاهرة',
        soc_wa: 'واتساب مباشر', float_wa: 'واتساب',
        rfq_total_lbl: 'إجمالي الأصناف:', rfq_submit: 'تأكيد وإرسال الطلب', rfq_clear: 'تفريغ'
      },
      en: {
        nav_home: 'Home', nav_stage: '3D Stage', nav_compare: 'Compare Brands',
        nav_catalog: 'Products Gallery', nav_iqf: 'IQF Tech', nav_contact: 'Export Inquiry',
        btn_rfq: 'RFQ Cart', hero_chip: 'Al Arabia Co. for Cooling & Packing',
        hero_t1: 'Locking Nature’s Freshness', hero_t2: 'In an Out-of-This-World Showcase',
        hero_desc: 'Finest Egyptian frozen vegetables and fruits crafted with Individual Quick Freezing (IQF) under our flagship brands FARM FREEZ and ACS — 100% natural and export-ready.',
        aura_all: '✨ Full Showcase', cta_stage: '🚀 Explore 3D Stage', cta_catalog: '🧊 Browse All 38 Products',
        stat_products: 'Frozen Products', stat_iqf: 'Instant IQF Freeze', stat_natural: '100% Natural', stat_weight: 'Standard Export Pack',
        badge_fresh: 'Freshness locked at harvest', badge_dual: 'Two Flagship Brands', badge_click: 'Click to inspect with loupe',
        stage_kicker: 'Immersive 3D Experience', stage_title: '3D Orbital Product Stage',
        stage_sub: 'Drag left/right or use controls to orbit through Farm Freez and ACS packs in 3D space. Click the center pack to launch the magnifying cryo-inspector.',
        f_all: 'All', btn_orbit_on: '⏸ Pause Auto-Orbit', btn_orbit_off: '▶ Play Auto-Orbit',
        btn_prev: 'Previous', btn_next: 'Next', btn_inspect: '🔍 Inspect with Loupe',
        cmp_kicker: 'Interactive Frost Curtain', cmp_title: 'Compare Farm Freez vs ACS Packaging',
        cmp_desc: 'Slide the glowing cryo-beam left and right to compare the packaging identity of the same product across Farm Freez and ACS Premium Quality.',
        cmp_view_ff: 'Farm Freez Details', cmp_view_acs: 'ACS Details',
        cat_kicker: 'Complete Product Catalog', cat_title: 'Holographic 3D Glass Gallery',
        cat_sub: 'Hover over any card for real-time 3D tilt and frost sheen. Filter by brand, category, or search instantly.',
        cat_all_brands: 'All (38)', type_all: 'All Categories', type_veg: '🥦 Vegetables', type_fruit: '🍓 Fruits', type_greens: '🌿 Greens & Legumes',
        btn_wide_grid: '⊞ Wide View', btn_compact_grid: '▦ Compact View',
        iqf_kicker: 'Smart Cryo Simulator', iqf_title: 'Experience IQF -18°C Flash Freezing',
        iqf_desc: 'Drag the temperature slider from field harvest down to -18°C to see how Al Arabia preserves cellular freshness and nutrients with zero clumping.',
        m_nutrients: 'Nutrient Lock', m_shelf: 'Shelf Life', m_clump: 'Clumping',
        st1_t: 'Peak-Ripeness Harvest', st1_d: 'Hand-selecting premium Egyptian crops directly from certified farms.',
        st2_t: 'Automated Sorting & Wash', st2_d: 'Precision optical sorting and hygienic washing under strict food-safety standards.',
        st3_t: 'IQF -18°C Flash Tunnel', st3_d: 'Instant individual freezing locking in cell structure and natural taste.',
        st4_t: 'Packing & Global Export', st4_d: 'Sealed in Farm Freez & ACS retail or bulk packs ready for reefer containers.',
        cnt_kicker: 'Export & Wholesale', cnt_title: 'Connect with Al Arabia Co.',
        cnt_desc: 'Whether you are a local distributor, supermarket chain, or global importer — our export team is ready to fulfill Farm Freez, ACS, or Private Label orders.',
        cnt_company: 'Al Arabia Co. for Cooling & Packing', cnt_brands: 'Available Brands', cnt_export: 'Export Readiness',
        cnt_export_sub: 'Reefer -18°C logistics to regional & global markets',
        lbl_name: 'Full Name', lbl_company: 'Company Name', lbl_email: 'Email Address',
        lbl_interest: 'Brand of Interest', lbl_msg: 'Order Details & Quantities', btn_send: 'Send Export & Pricing Inquiry',
        footer_copy: '© 2026 Al Arabia Co. for Cooling & Packing — Farm Freez & ACS. All rights reserved.',
        loupe_hint: '🔍 Move pointer over the pack to activate the live 2.2x optical loupe',
        sp_tech: 'Freezing Tech', sp_weight: 'Available Packs', sp_purity: 'Purity', sp_nat: '100% Natural', sp_shelf: 'Shelf Life', sp_months: '18 - 24 Months',
        sp_carton_title: '📦 Carton & Packing Specifications',
        sp_c400_bags: '20 Bags / Carton', sp_c400_wt: 'Carton Weight: 8 kg',
        sp_c1k_bags: '10 Bags / Carton', sp_c1k_wt: 'Carton Weight: 10 kg',
        sp_c25k_bags: '4 Bags / Carton', sp_c25k_wt: 'Carton Weight: 10 kg',
        btn_add_rfq: '+ Add to RFQ Cart', rfq_title: '📦 RFQ Inquiry Cart',
        rfq_sub: 'Select products and desired pack weight (400g / 1kg / 2.5kg) to request an instant quote.',
        nav_certs: 'Certifications', cert_kicker: 'Globally Certified Quality',
        cert_title: 'International Food Safety & Quality Certificates',
        cert_sub: 'Certified to the highest international food safety and quality standards for export to the US, Europe, and Arab markets. Click any certificate to inspect in full view.',
        cnt_phone_lbl: 'Contact Us for Any Inquiries', cnt_email_lbl: 'Official & Export Emails',
        cnt_addr_lbl: 'Factory & Head Office',
        cnt_addr_val: 'Factory: Kilo 19 Cairo-Belbeis Desert Rd (next to Kiriazi), Sharqia • HQ: 13 El Marwa Bldgs, Kolyet El Banat, Heliopolis, Cairo',
        soc_wa: 'WhatsApp Direct', float_wa: 'WhatsApp',
        rfq_total_lbl: 'Total Items:', rfq_submit: 'Confirm & Send RFQ', rfq_clear: 'Clear'
      }
    };

    const state = {
      lang: 'ar',
      aura: 'all',
      stageBrand: 'all',
      stageIdx: 0,
      autoOrbit: true,
      compareKey: 'broccoli',
      catBrand: 'all',
      catType: 'all',
      search: '',
      wideGrid: false,
      modalProductId: null,
      rfq: {}
    };

    const byId = (id) => document.getElementById(id);
    const getProduct = (id) => PRODUCTS.find((p) => p.id === id) || PRODUCTS[0];
    const pName = (p) => (state.lang === 'ar' ? p.ar : p.en);
    const pSub = (p) => (state.lang === 'ar' ? p.en : p.ar);
    const pDesc = (p) => (state.lang === 'ar' ? p.descAr : p.descEn);

    // Toast helper
    let toastTimer = null;
    function showToast(msg) {
      const el = byId('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
    }

    // 1. Interactive Frost Particle Canvas
    function initFrostCanvas() {
      const canvas = byId('frostCanvas');
      const ctx = canvas.getContext('2d');
      let w = (canvas.width = window.innerWidth);
      let h = (canvas.height = window.innerHeight);
      const pointer = { x: -999, y: -999 };

      const count = Math.min(85, Math.floor((w * h) / 17000));
      const particles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 2.4 + 0.8,
        vx: (Math.random() - 0.5) * 0.35,
        vy: Math.random() * 0.45 + 0.15,
        alpha: Math.random() * 0.55 + 0.18
      }));

      window.addEventListener('resize', () => {
        w = canvas.width = window.innerWidth;
        h = canvas.height = window.innerHeight;
      });
      window.addEventListener('pointermove', (e) => {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      });

      function tick() {
        ctx.clearRect(0, 0, w, h);
        const accentColor = state.aura === 'farmfreez' ? '74, 222, 128' : state.aura === 'acs' ? '56, 189, 248' : '148, 226, 255';
        for (const p of particles) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 110 && dist > 1) {
            p.x += (dx / dist) * 1.4;
            p.y += (dy / dist) * 1.4;
          }
          p.x += p.vx;
          p.y += p.vy;
          if (p.y > h + 10) { p.y = -10; p.x = Math.random() * w; }
          if (p.x < -10) p.x = w + 10;
          if (p.x > w + 10) p.x = -10;

          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${accentColor}, ${p.alpha})`;
          ctx.fill();
        }
        requestAnimationFrame(tick);
      }
      tick();
    }

    // 2. Hero 3D Portal Tilt
    function initHeroPortal() {
      const portal = byId('heroPortal');
      const glare = byId('portalGlare');
      portal.addEventListener('pointermove', (e) => {
        const rect = portal.getBoundingClientRect();
        const rx = (e.clientX - rect.left) / rect.width;
        const ry = (e.clientY - rect.top) / rect.height;
        const tiltY = (rx - 0.5) * 18;
        const tiltX = (0.5 - ry) * 18;
        portal.style.transform = `rotateX(${tiltX}deg) rotateY(${tiltY}deg)`;
        glare.style.setProperty('--gx', `${rx * 100}%`);
        glare.style.setProperty('--gy', `${ry * 100}%`);
      });
      portal.addEventListener('pointerleave', () => {
        portal.style.transform = 'rotateX(0deg) rotateY(0deg)';
      });

      document.querySelectorAll('[data-quick-open]').forEach((img) => {
        img.addEventListener('click', (e) => {
          e.stopPropagation();
          openInspector(img.getAttribute('data-quick-open'));
        });
      });
    }

    // 3. 3D Orbital Coverflow Stage
    let orbitInterval = null;
    function getStageList() {
      if (state.stageBrand === 'all') return PRODUCTS;
      return PRODUCTS.filter((p) => p.brand === state.stageBrand);
    }

    function renderCoverflow() {
      const vp = byId('coverflowViewport');
      const list = getStageList();
      if (state.stageIdx >= list.length) state.stageIdx = 0;
      if (state.stageIdx < 0) state.stageIdx = list.length - 1;

      vp.querySelectorAll('.cf-card').forEach((n) => n.remove());

      const total = list.length;
      const visibleRange = 3;
      for (let offset = -visibleRange; offset <= visibleRange; offset++) {
        const idx = (state.stageIdx + offset + total) % total;
        const item = list[idx];
        const absOff = Math.abs(offset);
        const dirFactor = state.lang === 'ar' ? -1 : 1;
        const tx = offset * 175 * dirFactor;
        const tz = -absOff * 135;
        const ry = -offset * 28 * dirFactor;
        const sc = 1 - absOff * 0.13;
        const op = absOff === 0 ? 1 : Math.max(0.25, 0.85 - absOff * 0.22);

        const card = document.createElement('div');
        card.className = 'cf-card' + (offset === 0 ? ' is-center' : '');
        card.style.transform = `translateX(${tx}px) translateZ(${tz}px) rotateY(${ry}deg) scale(${sc})`;
        card.style.zIndex = String(20 - absOff);
        card.style.opacity = String(op);
        card.style.filter = absOff > 1 ? `blur(${(absOff - 1) * 1.4}px)` : 'none';

        card.innerHTML = `
          <div class="cf-card-img-wrap">
            <span class="cf-brand-tag ${item.brand === 'farmfreez' ? 'tag-ff' : 'tag-acs'}">${item.brand === 'farmfreez' ? 'FARM FREEZ' : 'ACS'}</span>
            <img src="${item.img}" alt="${pName(item)}" loading="lazy" />
          </div>
          <div class="cf-meta">
            <h3>${pName(item)}</h3>
            <p>${pSub(item)}</p>
          </div>
        `;
        card.addEventListener('click', () => {
          if (offset === 0) {
            openInspector(item.id);
          } else {
            state.stageIdx = idx;
            renderCoverflow();
          }
        });
        vp.appendChild(card);
      }

      const activeItem = list[state.stageIdx];
      byId('stageActiveInfo').textContent = `(${state.stageIdx + 1} / ${total})`;
      const sBadge = byId('stageSpotlightBadge');
      if (sBadge) {
        sBadge.textContent = activeItem.brand === 'farmfreez' ? 'FARM FREEZ' : 'ACS PREMIUM';
        sBadge.className = 'cf-brand-tag ' + (activeItem.brand === 'farmfreez' ? 'tag-ff' : 'tag-acs');
        byId('stageSpotlightTitle').textContent = pName(activeItem);
        byId('stageSpotlightDesc').textContent = pDesc(activeItem);
      }
      const dotsWrap = byId('stageDots');
      if (dotsWrap) {
        dotsWrap.innerHTML = '';
        const maxDots = Math.min(total, 14);
        for (let d = 0; d < maxDots; d++) {
          const targetIdx = Math.floor((d / maxDots) * total);
          const dot = document.createElement('button');
          dot.type = 'button';
          dot.className = 'stage-dot' + (Math.floor((state.stageIdx / total) * maxDots) === d ? ' active' : '');
          dot.setAttribute('aria-label', `${d + 1}`);
          dot.addEventListener('click', () => { state.stageIdx = targetIdx; renderCoverflow(); });
          dotsWrap.appendChild(dot);
        }
      }
    }

    function startOrbit() {
      clearInterval(orbitInterval);
      if (state.autoOrbit) {
        orbitInterval = setInterval(() => {
          state.stageIdx++;
          renderCoverflow();
        }, 3200);
      }
    }

    function initCoverflowControls() {
      byId('cfPrevBtn').addEventListener('click', () => { state.stageIdx--; renderCoverflow(); });
      byId('cfNextBtn').addEventListener('click', () => { state.stageIdx++; renderCoverflow(); });
      byId('cfInspectBtn').addEventListener('click', () => {
        const list = getStageList();
        openInspector(list[state.stageIdx].id);
      });
      byId('cfAddRfqBtn').addEventListener('click', () => {
        const list = getStageList();
        addToRfq(list[state.stageIdx].id);
      });
      byId('autoOrbitBtn').addEventListener('click', () => {
        state.autoOrbit = !state.autoOrbit;
        byId('autoOrbitBtn').textContent = state.autoOrbit ? I18N[state.lang].btn_orbit_on : I18N[state.lang].btn_orbit_off;
        startOrbit();
      });

      byId('stageBrandFilters').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-stage-brand]');
        if (!btn) return;
        state.stageBrand = btn.getAttribute('data-stage-brand');
        state.stageIdx = 0;
        byId('stageBrandFilters').querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderCoverflow();
      });

      // Swipe / Drag on Coverflow
      const vp = byId('coverflowViewport');
      let dragStartX = null;
      vp.addEventListener('pointerdown', (e) => { dragStartX = e.clientX; });
      vp.addEventListener('pointerup', (e) => {
        if (dragStartX === null) return;
        const diff = e.clientX - dragStartX;
        if (Math.abs(diff) > 40) {
          const step = (diff > 0 ? -1 : 1) * (state.lang === 'ar' ? -1 : 1);
          state.stageIdx += step;
          renderCoverflow();
        }
        dragStartX = null;
      });
      vp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') { state.stageIdx += state.lang === 'ar' ? -1 : 1; renderCoverflow(); }
        if (e.key === 'ArrowLeft') { state.stageIdx += state.lang === 'ar' ? 1 : -1; renderCoverflow(); }
      });
    }

    // 4. Interactive Brand Comparator
    function renderComparator() {
      const sel = byId('compareSelector');
      sel.innerHTML = '';
      COMPARE_PAIRS.forEach((pair) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'filter-pill' + (pair.key === state.compareKey ? ' active' : '');
        btn.textContent = state.lang === 'ar' ? pair.ar : pair.en;
        btn.addEventListener('click', () => {
          state.compareKey = pair.key;
          renderComparator();
        });
        sel.appendChild(btn);
      });

      const current = COMPARE_PAIRS.find((p) => p.key === state.compareKey) || COMPARE_PAIRS[0];
      const ff = getProduct(current.ff);
      const acs = getProduct(current.acs);
      byId('cmpImgLeft').src = current.cmpFf;
      byId('cmpImgLeft').alt = pName(ff);
      byId('cmpImgRight').src = current.cmpAcs;
      byId('cmpImgRight').alt = pName(acs);
    }

    function initComparatorControls() {
      const range = byId('cmpRange');
      const topLayer = byId('cmpTopLayer');
      const divider = byId('cmpDivider');

      function updateSplit(val) {
        topLayer.style.clipPath = `inset(0 ${100 - val}% 0 0)`;
        divider.style.left = `${val}%`;
      }
      range.addEventListener('input', (e) => updateSplit(Number(e.target.value)));
      updateSplit(50);

      byId('cmpInspectFF').addEventListener('click', () => {
        const pair = COMPARE_PAIRS.find((p) => p.key === state.compareKey) || COMPARE_PAIRS[0];
        openInspector(pair.ff);
      });
      byId('cmpInspectACS').addEventListener('click', () => {
        const pair = COMPARE_PAIRS.find((p) => p.key === state.compareKey) || COMPARE_PAIRS[0];
        openInspector(pair.acs);
      });
    }

    // 5. Holographic 3D Tilt Product Catalog
    function renderCatalog() {
      const grid = byId('catalogGrid');
      grid.classList.toggle('wide-mode', state.wideGrid);
      const q = state.search.trim().toLowerCase();

      const filtered = PRODUCTS.filter((p) => {
        if (state.catBrand !== 'all' && p.brand !== state.catBrand) return false;
        if (state.catType !== 'all' && p.type !== state.catType) return false;
        if (q && !(p.ar.toLowerCase().includes(q) || p.en.toLowerCase().includes(q))) return false;
        return true;
      });

      grid.innerHTML = '';
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = state.lang === 'ar' ? 'لم يتم العثور على منتجات مطابقة لبحثك. جرّب كلمة أخرى.' : 'No matching products found. Try another keyword.';
        grid.appendChild(empty);
        return;
      }

      filtered.forEach((p) => {
        const card = document.createElement('article');
        card.className = 'product-card';
        card.innerHTML = `
          <div class="product-media" data-open-id="${p.id}">
            <span class="cf-brand-tag ${p.brand === 'farmfreez' ? 'tag-ff' : 'tag-acs'}">${p.brand === 'farmfreez' ? 'FARM FREEZ' : 'ACS'}</span>
            <img src="${p.img}" alt="${pName(p)}" loading="lazy" />
            <span class="iqf-mini-badge" dir="ltr">IQF -18°C</span>
          </div>
          <div class="product-body">
            <h3 class="product-title">${pName(p)}</h3>
            <p class="product-sub">${pSub(p)}</p>
          </div>
          <div class="product-actions">
            <button type="button" class="card-btn" data-open-id="${p.id}">${state.lang === 'ar' ? '🔍 معاينة' : '🔍 Inspect'}</button>
            <button type="button" class="card-btn add-rfq" data-add-id="${p.id}">${state.lang === 'ar' ? '+ تسعير' : '+ RFQ'}</button>
          </div>
        `;

        // 3D Tilt & Specular Sheen
        card.addEventListener('pointermove', (e) => {
          const r = card.getBoundingClientRect();
          const x = (e.clientX - r.left) / r.width;
          const y = (e.clientY - r.top) / r.height;
          card.style.setProperty('--mx', `${x * 100}%`);
          card.style.setProperty('--my', `${y * 100}%`);
          card.style.transform = `perspective(700px) rotateX(${(0.5 - y) * 10}deg) rotateY(${(x - 0.5) * 10}deg)`;
        });
        card.addEventListener('pointerleave', () => {
          card.style.transform = 'perspective(700px) rotateX(0deg) rotateY(0deg)';
        });

        grid.appendChild(card);
      });
    }

    function initCatalogControls() {
      byId('catalogBrandFilters').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cat-brand]');
        if (!btn) return;
        state.catBrand = btn.getAttribute('data-cat-brand');
        byId('catalogBrandFilters').querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderCatalog();
      });

      byId('catalogTypeFilters').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cat-type]');
        if (!btn) return;
        state.catType = btn.getAttribute('data-cat-type');
        byId('catalogTypeFilters').querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderCatalog();
      });

      byId('catalogSearch').addEventListener('input', (e) => {
        state.search = e.target.value;
        renderCatalog();
      });

      byId('gridModeToggle').addEventListener('click', () => {
        state.wideGrid = !state.wideGrid;
        byId('gridModeToggle').textContent = state.wideGrid ? I18N[state.lang].btn_compact_grid : I18N[state.lang].btn_wide_grid;
        renderCatalog();
      });

      byId('catalogGrid').addEventListener('click', (e) => {
        const openEl = e.target.closest('[data-open-id]');
        if (openEl) {
          openInspector(openEl.getAttribute('data-open-id'));
          return;
        }
        const addEl = e.target.closest('[data-add-id]');
        if (addEl) {
          addToRfq(addEl.getAttribute('data-add-id'));
        }
      });
    }

    // 6. Dual-Track Infinite Kinetic Ribbon
    function renderRibbons() {
      const row1 = byId('ribbonRow1');
      const row2 = byId('ribbonRow2');
      const half = Math.ceil(PRODUCTS.length / 2);
      const firstHalf = PRODUCTS.slice(0, half);
      const secondHalf = PRODUCTS.slice(half);

      const buildRow = (container, items) => {
        container.innerHTML = '';
        const doubled = [...items, ...items];
        doubled.forEach((p) => {
          const el = document.createElement('div');
          el.className = 'ribbon-item';
          el.innerHTML = `<img src="${p.img}" alt="${pName(p)}" loading="lazy" /><span>${pName(p)}</span>`;
          el.addEventListener('click', () => openInspector(p.id));
          container.appendChild(el);
        });
      };
      buildRow(row1, firstHalf);
      buildRow(row2, secondHalf);
    }

    // 7. Interactive IQF Temperature Simulator
    function initIqfSimulator() {
      const slider = byId('tempSlider');
      const tempVal = byId('tempValue');
      const tempStatus = byId('tempStatus');
      const overlay = byId('iqfFrostOverlay');
      const mNut = byId('metricNutrients');
      const mShelf = byId('metricShelf');
      const mClump = byId('metricClump');

      function updateTemp(t) {
        tempVal.textContent = `${t > 0 ? '+' : ''}${t}°C`;
        const cryoProgress = Math.max(0, Math.min(1, (25 - t) / 43));
        overlay.style.opacity = String(0.15 + cryoProgress * 0.85);

        if (t <= -15) {
          tempVal.style.color = '#38bdf8';
          tempStatus.textContent = state.lang === 'ar' ? '❄️ تجميد فردي مثالي (IQF -18°C)' : '❄️ Optimal IQF Flash Freeze';
          mNut.textContent = '99%';
          mShelf.textContent = state.lang === 'ar' ? '24 شهراً' : '24 mo';
          mClump.textContent = '0%';
        } else if (t <= 0) {
          tempVal.style.color = '#7dd3fc';
          tempStatus.textContent = state.lang === 'ar' ? '🧊 مرحلة التبريد العميق' : '🧊 Deep Chilling Zone';
          mNut.textContent = '92%';
          mShelf.textContent = state.lang === 'ar' ? '6 أشهر' : '6 mo';
          mClump.textContent = '12%';
        } else if (t <= 10) {
          tempVal.style.color = '#4ade80';
          tempStatus.textContent = state.lang === 'ar' ? '💧 مرحلة الغسيل والتبريد المبدئي' : '💧 Wash & Pre-Cooling Stage';
          mNut.textContent = '86%';
          mShelf.textContent = state.lang === 'ar' ? '7 أيام' : '7 days';
          mClump.textContent = '0%';
        } else {
          tempVal.style.color = '#fbbf24';
          tempStatus.textContent = state.lang === 'ar' ? '☀️ حرارة المزرعة لحظة الحصاد' : '☀️ Field Harvest Temperature';
          mNut.textContent = '100%';
          mShelf.textContent = state.lang === 'ar' ? '3 أيام' : '3 days';
          mClump.textContent = '0%';
        }
      }

      slider.addEventListener('input', (e) => updateTemp(Number(e.target.value)));
      byId('iqfSteps').addEventListener('click', (e) => {
        const step = e.target.closest('.iqf-step');
        if (!step) return;
        byId('iqfSteps').querySelectorAll('.iqf-step').forEach((s) => s.classList.remove('active'));
        step.classList.add('active');
        const targetTemp = Number(step.getAttribute('data-step-temp'));
        slider.value = String(targetTemp);
        updateTemp(targetTemp);
      });

      updateTemp(-18);
      window._refreshIqf = () => updateTemp(Number(slider.value));
    }

    // 8. 3D Lightbox & Optical Magnifying Loupe
    function openInspector(productId) {
      const p = getProduct(productId);
      state.modalProductId = p.id;
      const badge = byId('modalBrandBadge');
      badge.textContent = p.brand === 'farmfreez' ? 'FARM FREEZ' : 'ACS PREMIUM QUALITY';
      badge.className = 'cf-brand-tag ' + (p.brand === 'farmfreez' ? 'tag-ff' : 'tag-acs');
      byId('modalTitle').textContent = pName(p);
      byId('modalSub').textContent = pSub(p);
      byId('modalDesc').textContent = pDesc(p);
      const img = byId('modalImg');
      img.src = p.img;
      img.alt = pName(p);
      byId('cryoLoupe').style.backgroundImage = `url("${p.img}")`;
      byId('inspectorModal').classList.add('open');
    }

    function initInspectorControls() {
      const modal = byId('inspectorModal');
      const stage = byId('loupeStage');
      const loupe = byId('cryoLoupe');
      const img = byId('modalImg');

      byId('closeModalBtn').addEventListener('click', () => modal.classList.remove('open'));
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });

      byId('modalPrevBtn').addEventListener('click', () => {
        const i = PRODUCTS.findIndex((p) => p.id === state.modalProductId);
        openInspector(PRODUCTS[(i - 1 + PRODUCTS.length) % PRODUCTS.length].id);
      });
      byId('modalNextBtn').addEventListener('click', () => {
        const i = PRODUCTS.findIndex((p) => p.id === state.modalProductId);
        openInspector(PRODUCTS[(i + 1) % PRODUCTS.length].id);
      });
      byId('modalAddRfqBtn').addEventListener('click', () => {
        if (state.modalProductId) addToRfq(state.modalProductId);
      });

      // Live 2.2x Optical Magnifying Loupe
      stage.addEventListener('pointermove', (e) => {
        const rect = stage.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const px = (x / rect.width) * 100;
        const py = (y / rect.height) * 100;

        loupe.style.display = 'block';
        loupe.style.left = `${x - 77}px`;
        loupe.style.top = `${y - 77}px`;
        loupe.style.backgroundSize = `${rect.width * 2.2}px ${rect.height * 2.2}px`;
        loupe.style.backgroundPosition = `${px}% ${py}%`;

        img.style.transform = `rotateX(${(0.5 - y / rect.height) * 14}deg) rotateY(${(x / rect.width - 0.5) * 14}deg)`;
      });
      stage.addEventListener('pointerleave', () => {
        loupe.style.display = 'none';
        img.style.transform = 'rotateX(0deg) rotateY(0deg)';
      });

      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          modal.classList.remove('open');
          byId('rfqDrawerBackdrop').classList.remove('open');
        }
      });
    }

    // 9. RFQ Cart Drawer (Product + Pack Weight Selector, No Quantities)
    const RFQ_WEIGHTS = ['400g', '1kg', '2.5kg'];

    function addToRfq(id) {
      if (!state.rfq[id] || !RFQ_WEIGHTS.includes(state.rfq[id])) {
        state.rfq[id] = '400g';
      }
      renderRfq();
      const p = getProduct(id);
      showToast(state.lang === 'ar' ? `تمت إضافة "${p.ar}" إلى طلب التسعير` : `Added "${p.en}" to RFQ Cart`);
    }

    function renderRfq() {
      const list = byId('rfqList');
      const entries = Object.entries(state.rfq);
      byId('cartCount').textContent = String(entries.length);
      byId('rfqTotalCartons').textContent = String(entries.length);

      list.innerHTML = '';
      if (entries.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = state.lang === 'ar' ? 'السلة فارغة حالياً. أضف منتجات من المعرض لطلب عرض سعر.' : 'Your RFQ cart is empty. Add products from the gallery to request a quote.';
        list.appendChild(empty);
        return;
      }

      entries.forEach(([id, weight]) => {
        const p = getProduct(id);
        const activeWeight = RFQ_WEIGHTS.includes(weight) ? weight : '400g';
        const row = document.createElement('div');
        row.className = 'rfq-item';
        const weightButtons = RFQ_WEIGHTS.map((w) =>
          `<button type="button" class="rfq-weight-btn ${w === activeWeight ? 'active' : ''}" data-weight-id="${id}" data-weight-val="${w}">${w}</button>`
        ).join('');
        row.innerHTML = `
          <img src="${p.img}" alt="${pName(p)}" />
          <div style="flex: 1; min-width: 0;">
            <div style="font-weight: 800; font-size: 0.9rem;">${pName(p)}</div>
            <div style="font-size: 0.74rem; color: var(--text-muted);">${p.brand === 'farmfreez' ? 'FARM FREEZ' : 'ACS'}</div>
            <div class="rfq-weight-row" role="group" aria-label="Pack Weight">
              ${weightButtons}
            </div>
          </div>
          <button type="button" class="pill-btn" style="padding: 6px 10px;" data-del-id="${id}">✕</button>
        `;
        list.appendChild(row);
      });
    }

    function initRfqControls() {
      const drawer = byId('rfqDrawerBackdrop');
      byId('openRfqBtn').addEventListener('click', () => drawer.classList.add('open'));
      byId('closeDrawerBtn').addEventListener('click', () => drawer.classList.remove('open'));
      drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.classList.remove('open'); });

      byId('rfqList').addEventListener('click', (e) => {
        const wBtn = e.target.closest('[data-weight-id]');
        if (wBtn) {
          const id = wBtn.getAttribute('data-weight-id');
          const val = wBtn.getAttribute('data-weight-val');
          if (RFQ_WEIGHTS.includes(val)) {
            state.rfq[id] = val;
            renderRfq();
          }
          return;
        }
        const delBtn = e.target.closest('[data-del-id]');
        if (delBtn) {
          delete state.rfq[delBtn.getAttribute('data-del-id')];
          renderRfq();
        }
      });

      byId('clearRfqBtn').addEventListener('click', () => {
        state.rfq = {};
        renderRfq();
      });

      byId('submitRfqBtn').addEventListener('click', () => {
        const count = Object.keys(state.rfq).length;
        if (count === 0) {
          showToast(state.lang === 'ar' ? 'أضف منتجاً واحداً على الأقل أولاً.' : 'Please add at least one product first.');
          return;
        }
        drawer.classList.remove('open');
        const summary = Object.entries(state.rfq).map(([id, w]) => {
          const weightLabel = RFQ_WEIGHTS.includes(w) ? w : '400g';
          return `• ${pName(getProduct(id))} — ${weightLabel}`;
        }).join('\n');
        byId('cMsg').value = (state.lang === 'ar' ? 'طلب عرض سعر للأصناف التالية:\n' : 'RFQ for the following items:\n') + summary;
        switchPage('contact');
        showToast(state.lang === 'ar' ? 'تم تجهيز الأصناف في نموذج التواصل — أكمل بياناتك للإرسال' : 'Items loaded into the contact form — complete your details to send');
      });
    }

    // 10. Language, Brand Aura, Mobile Nav & Contact Form
    function applyLanguage() {
      const html = document.documentElement;
      html.lang = state.lang;
      html.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
      byId('langToggle').textContent = state.lang === 'ar' ? 'EN' : 'عربي';

      document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (I18N[state.lang][key]) el.textContent = I18N[state.lang][key];
      });

      byId('catalogSearch').placeholder = state.lang === 'ar'
        ? 'ابحث عن منتج... (بروكلي، فراولة، بامية...)'
        : 'Search products... (Broccoli, Strawberry, Okra...)';
      byId('autoOrbitBtn').textContent = state.autoOrbit ? I18N[state.lang].btn_orbit_on : I18N[state.lang].btn_orbit_off;
      byId('gridModeToggle').textContent = state.wideGrid ? I18N[state.lang].btn_compact_grid : I18N[state.lang].btn_wide_grid;

      renderCoverflow();
      renderComparator();
      renderCatalog();
      renderRibbons();
      renderCertificates();
      renderRfq();
      if (window._refreshIqf) window._refreshIqf();
    }

    function initGlobalControls() {
      byId('langToggle').addEventListener('click', () => {
        state.lang = state.lang === 'ar' ? 'en' : 'ar';
        applyLanguage();
      });

      document.querySelectorAll('[data-set-brand]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const b = btn.getAttribute('data-set-brand');
          state.aura = b;
          document.documentElement.setAttribute('data-brand', b);
          document.querySelectorAll('[data-set-brand]').forEach((x) => x.classList.remove('active'));
          btn.classList.add('active');
          showToast(b === 'farmfreez' ? '🌿 تم تفعيل هوية Farm Freez' : b === 'acs' ? '❄️ تم تفعيل هوية ACS Premium' : '✨ تم تفعيل العرض الشامل للشركة');
        });
      });

      const drawerNav = byId('mobileDrawerNav');
      const drawerBackdrop = byId('mobileDrawerBackdrop');
      const closeDrawerBtn = byId('closeMobileMenuBtn');
      const setMobileDrawer = (open) => {
        if (!drawerNav) return;
        drawerNav.classList.toggle('open', open);
        if (drawerBackdrop) drawerBackdrop.classList.toggle('open', open);
        document.body.style.overflow = open ? 'hidden' : '';
      };
      byId('mobileMenuBtn').addEventListener('click', () => {
        setMobileDrawer(!drawerNav.classList.contains('open'));
      });
      if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', () => setMobileDrawer(false));
      if (drawerBackdrop) drawerBackdrop.addEventListener('click', () => setMobileDrawer(false));
      drawerNav.addEventListener('click', (e) => {
        const link = e.target.closest('a[data-page-link]');
        if (link) setMobileDrawer(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && drawerNav.classList.contains('open')) setMobileDrawer(false);
      });

      byId('contactForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = byId('cName').value.trim();
        const email = byId('cEmail').value.trim();
        const msg = byId('cMsg').value.trim();
        if (!name || !email || !msg) {
          showToast(state.lang === 'ar' ? 'يرجى استكمال الحقول المطلوبة أولاً.' : 'Please fill in all required fields.');
          return;
        }
        showToast(state.lang === 'ar' ? '✅ تم استلام طلبك بنجاح! سيتواصل معك فريق التصدير قريباً.' : '✅ Inquiry received! Our export team will contact you shortly.');
        e.target.reset();
      });
    }

    // 10.5 International Quality Certificates Vault
    function renderCertificates() {
      const grid = byId('certGrid');
      if (!grid) return;
      grid.innerHTML = '';
      CERTIFICATES.forEach((c) => {
        const card = document.createElement('article');
        card.className = 'cert-card';
        card.innerHTML = `
          <div class="cert-thumb-wrap">
            <img src="${c.img}" alt="${state.lang === 'ar' ? c.ar : c.en}" loading="lazy" />
          </div>
          <span class="cert-code-chip" dir="ltr">${c.code}</span>
          <h3 style="font-size: 0.98rem; font-weight: 800; line-height: 1.35;">${state.lang === 'ar' ? c.ar : c.en}</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted);">${state.lang === 'ar' ? c.validAr : c.validEn}</p>
          <button type="button" class="card-btn" style="margin-top: auto;">${state.lang === 'ar' ? '🔍 عرض الشهادة كاملة' : '🔍 View Full Certificate'}</button>
        `;
        card.addEventListener('click', () => openCertModal(c));
        grid.appendChild(card);
      });
    }

    function openCertModal(c) {
      byId('certModalCode').textContent = c.code;
      byId('certModalTitle').textContent = state.lang === 'ar' ? c.ar : c.en;
      byId('certModalMeta').textContent = state.lang === 'ar' ? c.validAr : c.validEn;
      byId('certModalImg').src = c.img;
      byId('certModalImg').alt = state.lang === 'ar' ? c.ar : c.en;
      byId('certModal').classList.add('open');
    }

    function initCertModal() {
      const modal = byId('certModal');
      byId('closeCertModalBtn').addEventListener('click', () => modal.classList.remove('open'));
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') modal.classList.remove('open');
      });
    }

    // 10.6 Dedicated Multi-Page Router
    const VALID_PAGES = ['home', 'compare', 'catalog', 'iqf', 'certificates', 'contact'];
    function switchPage(pageName, updateHash = true) {
      const target = VALID_PAGES.includes(pageName) ? pageName : 'home';
      document.querySelectorAll('.page-view').forEach((v) => v.classList.remove('active-page'));
      const activeView = byId('page-' + target);
      if (activeView) activeView.classList.add('active-page');

      document.querySelectorAll('[data-page-link]').forEach((a) => {
        a.classList.toggle('active', a.getAttribute('data-page-link') === target);
      });
      byId('mobileDrawerNav').classList.remove('open');
      if (byId('mobileDrawerBackdrop')) byId('mobileDrawerBackdrop').classList.remove('open');
      document.body.style.overflow = '';
      if (updateHash && window.location.hash !== '#' + target) {
        try { history.replaceState(null, '', '#' + target); } catch (e) {}
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function initRouter() {
      document.addEventListener('click', (e) => {
        const link = e.target.closest('[data-page-link]');
        if (!link) return;
        e.preventDefault();
        switchPage(link.getAttribute('data-page-link'));
      });
      window.addEventListener('hashchange', () => {
        const h = window.location.hash.replace('#', '');
        if (VALID_PAGES.includes(h)) switchPage(h, false);
      });
      const initial = window.location.hash.replace('#', '');
      switchPage(VALID_PAGES.includes(initial) ? initial : 'home', false);
    }

    // Boot
    window.addEventListener('DOMContentLoaded', () => {
      initFrostCanvas();
      initHeroPortal();
      initCoverflowControls();
      initComparatorControls();
      initCatalogControls();
      initIqfSimulator();
      initInspectorControls();
      initRfqControls();
      initGlobalControls();
      initCertModal();
      initRouter();

      renderCoverflow();
      startOrbit();
      renderComparator();
      renderCatalog();
      renderRibbons();
      renderCertificates();
      renderRfq();
    });
