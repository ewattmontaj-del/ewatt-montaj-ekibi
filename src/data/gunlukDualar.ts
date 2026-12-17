export type DuaCategory =
  | 'İşe Başlama Duaları'
  | 'Bereket ve Rızık Duaları'
  | 'Kolaylık ve Başarı Duaları'
  | 'Şükür ve Huzur Duaları'
  | 'Korunma ve Hayır Duaları';

export interface GunlukDua {
  id: string;
  category: DuaCategory;
  arabic: string;
  turkish: string;
  source: string;
}

export const DUA_CATEGORIES: DuaCategory[] = [
  'İşe Başlama Duaları',
  'Bereket ve Rızık Duaları',
  'Kolaylık ve Başarı Duaları',
  'Şükür ve Huzur Duaları',
  'Korunma ve Hayır Duaları',
];

export const GUNLUK_DUALAR: GunlukDua[] = [
  // 1) İşe Başlama Duaları
  {
    id: 'is-1',
    category: 'İşe Başlama Duaları',
    arabic: 'رَبِّ اشْرَحْ لِي صَدْرِي ۝ وَيَسِّرْ لِي أَمْرِي ۝ وَاحْلُلْ عُقْدَةً مِنْ لِسَانِي ۝ يَفْقَهُوا قَوْلِي',
    turkish:
      'Rabbim! Göğsüme genişlik ver. İşimi bana kolaylaştır. Dilimdeki düğümü çöz ki sözümü iyi anlasınlar.',
    source: 'Kur\'ân-ı Kerîm, Tâhâ Sûresi, 25-28. Âyetler',
  },
  {
    id: 'is-2',
    category: 'İşe Başlama Duaları',
    arabic:
      'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا وَرِزْقًا طَيِّبًا وَعَمَلًا مُتَقَبَّلًا',
    turkish:
      "Allah'ım! Senden faydalı ilim, helal rızık ve makbul bir amel isterim.",
    source: 'İbn Mâce, Mukaddime, 17 (Hadis No: 925, Sahih)',
  },
  {
    id: 'is-3',
    category: 'İşe Başlama Duaları',
    arabic:
      'اللَّهُمَّ لَا سَهْلَ إِلَّا مَا جَعَلْتَهُ سَهْلًا وَأَنْتَ تَجْعَلُ الْحَزْنَ إِذَا شِئْتَ سَهْلًا',
    turkish:
      "Allah'ım! Senin kolay kıldığından başka kolay yoktur. Sen dilediğinde zorluğu da kolay kılarsın.",
    source: 'İbn Hibbân, Sahîh, No: 2427 (Sahih Hadis)',
  },

  // 2) Bereket ve Rızık Duaları
  {
    id: 'bereket-1',
    category: 'Bereket ve Rızık Duaları',
    arabic:
      'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
    turkish:
      'Rabbimiz! Bize dünyada da iyilik ver, ahirette de iyilik ver ve bizi cehennem azabından koru.',
    source: "Kur'ân-ı Kerîm, Bakara Sûresi, 201. Âyet",
  },
  {
    id: 'bereket-2',
    category: 'Bereket ve Rızık Duaları',
    arabic:
      'اللَّهُمَّ اكْفِنِي بِحَلَالِكَ عَنْ حَرَامِكَ وَأَغْنِنِي بِفَضْلِكَ عَمَّنْ سِوَاكَ',
    turkish:
      "Allah'ım! Helal rızkınla beni haramdan koru, lütfunla beni senden başkasına muhtaç etme.",
    source: 'Tirmizî, Deavât, 110 (Sahih Hadis)',
  },
  {
    id: 'bereket-3',
    category: 'Bereket ve Rızık Duaları',
    arabic: 'رَبِّ إِنِّي لِمَا أَنْزَلْتَ إِلَيَّ مِنْ خَيْرٍ فَقِيرٌ',
    turkish:
      'Rabbim! Doğrusu bana indireceğin her türlü hayra muhtacım.',
    source: "Kur'ân-ı Kerîm, Kasas Sûresi, 24. Âyet",
  },

  // 3) Kolaylık ve Başarı Duaları
  {
    id: 'kolaylik-1',
    category: 'Kolaylık ve Başarı Duaları',
    arabic:
      'رَبَّنَا آتِنَا مِنْ لَدُنْكَ رَحْمَةً وَهَيِّئْ لَنَا مِنْ أَمْرِنَا رَشَدًا',
    turkish:
      'Rabbimiz! Bize tarafından bir rahmet ver ve işimizde bize doğru yolu göster, başarıyı nasip eyle.',
    source: "Kur'ân-ı Kerîm, Kehf Sûresi, 10. Âyet",
  },
  {
    id: 'kolaylik-2',
    category: 'Kolaylık ve Başarı Duaları',
    arabic: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا',
    turkish:
      'Şüphesiz güçlükle beraber bir kolaylık vardır. Gerçekten, güçlükle beraber bir kolaylık vardır.',
    source: "Kur'ân-ı Kerîm, İnşirâh Sûresi, 5-6. Âyetler",
  },
  {
    id: 'kolaylik-3',
    category: 'Kolaylık ve Başarı Duaları',
    arabic: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ',
    turkish:
      'Allah bize yeter, O ne güzel vekildir.',
    source: "Kur'ân-ı Kerîm, Âl-i İmrân Sûresi, 173. Âyet",
  },

  // 4) Şükür ve Huzur Duaları
  {
    id: 'sukur-1',
    category: 'Şükür ve Huzur Duaları',
    arabic:
      'رَبِّ أَوْزِعْنِي أَنْ أَشْكُرَ نِعْمَتَكَ الَّتِي أَنْعَمْتَ عَلَيَّ وَعَلَىٰ وَالِدَيَّ وَأَنْ أَعْمَلَ صَالِحًا تَرْضَاهُ',
    turkish:
      'Rabbim! Bana ve anne babama verdiğin nimetlere şükretmemi ve hoşnut olacağın salih ameller işlememi nasip eyle.',
    source: "Kur'ân-ı Kerîm, Ahkâf Sûresi, 15. Âyet",
  },
  {
    id: 'sukur-2',
    category: 'Şükür ve Huzur Duaları',
    arabic: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ',
    turkish:
      "Allah'ım! Seni zikretmeye, sana şükretmeye ve sana en güzel şekilde kulluk etmeye bana yardım eyle.",
    source: 'Ebû Dâvûd, Vitir, 26; Nesâî, Sehv, 60 (Sahih Hadis)',
  },
  {
    id: 'sukur-3',
    category: 'Şükür ve Huzur Duaları',
    arabic:
      'رَبَّنَا أَفْرِغْ عَلَيْنَا صَبْرًا وَتَوَفَّنَا مُسْلِمِينَ',
    turkish:
      'Rabbimiz! Üzerimize sabır yağdır ve canımızı Müslüman olarak al.',
    source: "Kur'ân-ı Kerîm, A'râf Sûresi, 126. Âyet",
  },

  // 5) Korunma ve Hayır Duaları
  {
    id: 'korunma-1',
    category: 'Korunma ve Hayır Duaları',
    arabic:
      'بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ',
    turkish:
      "Bismillah, O'nun ismiyle yerde ve gökte hiçbir şey zarar veremez. O, hakkıyla işiten ve bilendir.",
    source: 'Ebû Dâvûd, Edeb, 101; Tirmizî, Deavât, 13 (Sahih Hadis)',
  },
  {
    id: 'korunma-2',
    category: 'Korunma ve Hayır Duaları',
    arabic:
      'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ وَالْعَجْزِ وَالْكَسَلِ',
    turkish:
      "Allah'ım! Kaygıdan, üzüntüden, acizlikten ve tembellikten sana sığınırım.",
    source: 'Buhârî, Deavât, 39 (Sahih Hadis)',
  },
  {
    id: 'korunma-3',
    category: 'Korunma ve Hayır Duaları',
    arabic:
      'اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَافِيَةَ فِي الدُّنْيَا وَالْآخِرَةِ',
    turkish:
      "Allah'ım! Dünyada ve ahirette afiyet isterim.",
    source: 'İbn Mâce, Dua, 8 (Sahih Hadis)',
  },
];

export const DUA_STORAGE_KEY = 'ewatt_gunluk_dua_gosterilenler_v1';
export const DUA_SESSION_KEY = 'ewatt_gunluk_dua_session_v1';
export const DUA_NEVER_SHOW_KEY = 'ewatt_gunluk_dua_gizle_v1';

