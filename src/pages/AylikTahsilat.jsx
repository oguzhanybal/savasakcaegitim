import { useEffect, useMemo, useState } from 'react'
import { supabase, tumSatirlariGetir } from '../lib/supabase'
import {
  paraFormat,
  taksitPlaniOlustur,
  bireBirBorclariOlustur,
  kantinBorclariOlustur,
  odemeToplamKalem,
} from '../lib/ekstreHesap'

// Taksitsiz, "kümülatif bakiye" mantığıyla işleyen kalemler — GelirRaporu.jsx
// ve Muhasebe/Ekstre tarafındaki AYLIK_KALEM_FIFO_KAPSAMI ile BİREBİR aynı liste.
const AYLIK_KALEM_FIFO_KAPSAMI = new Set(['Bire Bir', 'Yemek', 'Kantin'])

// Ayı "YYYY-MM" olarak YEREL saate göre üretir (toISOString KULLANILMIYOR —
// Türkiye UTC+3 gece yarısına yakın saatlerde bir gün geriye kayabiliyor,
// bkz. AylikOzet.jsx/GelirRaporu.jsx'teki aynı yaklaşım).
function ayAnahtari(tarihStr) {
  const d = new Date(tarihStr)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function ayEtiketi(ay) {
  return new Date(ay + '-01T12:00:00').toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })
}

function tarihFormat(tarihStr) {
  return new Date(tarihStr).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// "Ay ay, kim ne kadar ödemiş, o ay toplam ne kadar tahsil edilmiş" sorusuna
// doğrudan cevap veren, HAM odemeler kaydı üzerinden basit bir liste.
// GelirRaporu.jsx'ten FARKI: GelirRaporu taksit/aylık-kalem borcunun hangi
// DÖNEME ait olduğuna göre (FIFO) kalem bazında "beklenen/alınan" dağıtımı
// yapar; bu sayfa ise hiçbir dağıtım yapmadan "ödeme hangi TARİHTE fiilen
// yapılmışsa o ayın tahsilatı" mantığıyla, öğrenci bazında doğrudan bir liste
// sunar — "bu ay kimden ne kadar tahsil ettik" sorusuna hızlı bakış için.
// Sadece yönetici erişebilir (App.jsx'te kısıtlı, bkz. gelir-raporu/muhasebe).
export default function AylikTahsilat() {
  const [odemeler, setOdemeler] = useState([])
  const [loading, setLoading] = useState(true)
  const [seciliAy, setSeciliAy] = useState(null)
  // Aşağıdaki beşi, "o ay taksiti/borcu olup ödemeyenler" panelini
  // hesaplamak için gerekiyor — GelirRaporu.jsx'teki "Beklenen" hesabıyla
  // AYNI veri kaynakları ve AYNI kümülatif/FIFO mantık kullanılıyor (bkz.
  // aşağıdaki borcDetayMap useMemo'su).
  const [sozlesmeler, setSozlesmeler] = useState([])
  const [aylikBorclarHam, setAylikBorclarHam] = useState([])
  const [bireBirAtamalari, setBireBirAtamalari] = useState([])
  const [bireBirYoklama, setBireBirYoklama] = useState([])
  const [kantinAlislari, setKantinAlislari] = useState([])
  const [ogrenciler, setOgrenciler] = useState([])
  // Tarih sıralama yönü: 'eskidenYeniye' veya 'yeniyeEskiye' — hem öğrenci
  // satırlarının genel sırasını hem de her satırın içindeki ödemelerin
  // sırasını belirler, kullanıcı isteğiyle tercih edilebilir yapıldı
  // (bkz. aşağıdaki ogrenciGruplari useMemo'su). Varsayılan: yeniyeEskiye.
  const [siralamaYonu, setSiralamaYonu] = useState('yeniyeEskiye')
  // "Tahsilat Bekleyenler" paneli kullanıcı isteğiyle artık sayfa açılır
  // açılmaz otomatik görünmüyor (ekrana sığmıyordu) — kullanıcı KPI kartına
  // tıklayınca popup olarak açılıyor (GelirRaporu.jsx'teki hücre-detay
  // popup'uyla AYNI desen).
  const [bekleyenlerAcik, setBekleyenlerAcik] = useState(false)
  // Kalem Bazında Tahsilat kutucuklarından birine tıklanınca, o kalemin o
  // aydaki TEK TEK ödemelerini (tarih sırasına göre) gösteren popup — hangi
  // kalem seçiliyse onun adı burada tutulur, null ise popup kapalı
  // (kullanıcı isteğiyle eklendi, bkz. aşağıdaki secilenKalemOdemeleri).
  const [secilenKalem, setSecilenKalem] = useState(null)

  useEffect(() => {
    // ÖNEMLİ (bkz. supabase.js → tumSatirlariGetir yorumu): bu sayfa TÜM
    // ZAMANLARI ay ay listelediği için odemeler tablosunun TAMAMI gerekiyor —
    // filtresiz/sayfalamasız bir sorgu 1000 satırı geçince sessizce kesilip
    // en eski ayların kaybolmasına yol açabiliyordu (bkz. GelirRaporu.jsx'teki
    // aynı uyarı). Aynı sebeple borç kaynağı tablolar da TAMAMEN çekiliyor.
    Promise.all([
      tumSatirlariGetir(() =>
        supabase.from('odemeler').select('*, ogrenciler(ad_soyad)').order('tarih', { ascending: false })
      ),
      tumSatirlariGetir(() => supabase.from('sozlesmeler').select('*')),
      tumSatirlariGetir(() => supabase.from('aylik_borclar').select('*')),
      tumSatirlariGetir(() => supabase.from('bire_bir_atamalari').select('*')),
      tumSatirlariGetir(() => supabase.from('bire_bir_yoklama').select('*')),
      tumSatirlariGetir(() => supabase.from('kantin_alislar').select('*')),
      tumSatirlariGetir(() => supabase.from('ogrenciler').select('id, ad_soyad')),
    ]).then(([o, s, ab, bba, bby, ka, og]) => {
      setOdemeler(o.data || [])
      setSozlesmeler(s.data || [])
      setAylikBorclarHam(ab.data || [])
      setBireBirAtamalari(bba.data || [])
      setBireBirYoklama(bby.data || [])
      setKantinAlislari(ka.data || [])
      setOgrenciler(og.data || [])
      setLoading(false)
    })
  }, [])

  const ogrenciAdMap = useMemo(() => new Map(ogrenciler.map((o) => [o.id, o.ad_soyad])), [ogrenciler])

  const { aySatirlari, genelToplam } = useMemo(() => {
    const map = new Map() // "YYYY-MM" -> { toplam, odemeler: [...] }
    for (const o of odemeler) {
      if (!o.tarih) continue
      const ay = ayAnahtari(o.tarih)
      const tutar = Number(o.tutar) || 0
      if (!map.has(ay)) map.set(ay, { toplam: 0, odemeler: [] })
      const satir = map.get(ay)
      satir.toplam += tutar
      satir.odemeler.push({
        id: o.id,
        ogrenciAdi: o.ogrenciler?.ad_soyad || 'Bilinmeyen öğrenci',
        kalem: o.kalem || 'Belirtilmemiş',
        tarih: o.tarih,
        tutar,
      })
    }
    const genelToplam = odemeler.reduce((s, o) => s + (Number(o.tutar) || 0), 0)
    return { aySatirlari: map, genelToplam }
  }, [odemeler])

  // "Tahsilat Bekleyenler" paneli için: GelirRaporu.jsx'teki "Beklenen"
  // hesabıyla BİREBİR AYNI mantık (kümülatif/FIFO), ama kalem bazında değil,
  // doğrudan öğrenci bazında — "ay" -> Map(ogrenciId -> Map(kalem -> {beklenen,
  // alinan})). Taksitli kalemler (Okul/Kurs/Kitap/Deneme Kulübü) için her
  // taksitin kendi vade ayı, taksitsiz/FIFO kalemler (Bire Bir/Yemek/Kantin)
  // için borcun ait olduğu dönem esas alınır — ödemenin YATTIĞI tarih değil.
  const borcDetayMap = useMemo(() => {
    const map = new Map()
    function ekle(ay, ogrenciId, kalem, beklenen, alinan) {
      if (!ay || !ogrenciId) return
      if (!map.has(ay)) map.set(ay, new Map())
      const ogrMap = map.get(ay)
      if (!ogrMap.has(ogrenciId)) ogrMap.set(ogrenciId, new Map())
      const kalemMap = ogrMap.get(ogrenciId)
      if (!kalemMap.has(kalem)) kalemMap.set(kalem, { beklenen: 0, alinan: 0 })
      const kayit = kalemMap.get(kalem)
      kayit.beklenen += beklenen || 0
      kayit.alinan += alinan || 0
    }

    // ---- 1) Taksitli kalemler (sözleşmeler) ----
    for (const s of sozlesmeler) {
      if (!s.kalem) continue
      const kendiOdemeleri = odemeler.filter((o) => o.ogrenci_id === s.ogrenci_id && o.kalem && o.kalem.startsWith(s.kalem))
      const taksitler = taksitPlaniOlustur(s, kendiOdemeleri)
      for (const t of taksitler) {
        ekle(ayAnahtari(t.vade), s.ogrenci_id, s.kalem, t.tutar, t.odenenTutar)
      }
    }

    // ---- 2) Taksitsiz, kümülatif bakiye kalemleri (Bire Bir / Yemek / Kantin) ----
    const bireBirBorclar = bireBirBorclariOlustur(bireBirAtamalari, bireBirYoklama)
    const kantinBorclar = kantinBorclariOlustur(kantinAlislari)
    const aylikKalemBorclari = [...aylikBorclarHam, ...bireBirBorclar, ...kantinBorclar].filter(
      (b) => b.donem && b.ogrenci_id && AYLIK_KALEM_FIFO_KAPSAMI.has(b.kalem)
    )
    const gruplar = new Map() // "ogrenciId||kalem" -> [borç satırları]
    for (const b of aylikKalemBorclari) {
      const anahtar = `${b.ogrenci_id}||${b.kalem}`
      if (!gruplar.has(anahtar)) gruplar.set(anahtar, [])
      gruplar.get(anahtar).push(b)
    }
    for (const [anahtar, borclar] of gruplar) {
      const [ogrenciId, kalem] = anahtar.split('||')
      const kendiOdemeleri = odemeler.filter((o) => o.ogrenci_id === ogrenciId && o.kalem && o.kalem.startsWith(kalem))
      const odenenToplam = odemeToplamKalem(kendiOdemeleri, kalem, { yil: 9999, ay: 12 })
      const siraliBorclar = [...borclar].sort((a, b) => (a.donem < b.donem ? -1 : a.donem > b.donem ? 1 : 0))
      let kalanButce = odenenToplam
      for (const b of siraliBorclar) {
        const tutar = Number(b.tutar) || 0
        const odenen = Math.min(Math.max(kalanButce, 0), tutar)
        kalanButce -= odenen
        ekle(ayAnahtari(b.donem), ogrenciId, kalem, tutar, odenen)
      }
    }

    return map
  }, [sozlesmeler, aylikBorclarHam, bireBirAtamalari, bireBirYoklama, kantinAlislari, odemeler])

  // "Ay seçin" listesi: sadece ödeme kaydı olan aylar değil, o ay taksiti/borcu
  // vadesi gelmiş ama HİÇ ödeme yapılmamış aylar da listede olsun diye, iki
  // kaynağın ay anahtarları birleştiriliyor (bkz. GelirRaporu.jsx'teki aynı
  // "tumAylar" yaklaşımı).
  const aylar = useMemo(() => {
    const tumAylar = new Set([...aySatirlari.keys(), ...borcDetayMap.keys()])
    return [...tumAylar].sort((a, b) => (a < b ? 1 : -1))
  }, [aySatirlari, borcDetayMap])

  // Veri geldikten sonra, henüz bir ay seçilmediyse varsayılan ayı seç.
  // ÖNEMLİ: artık "aylar" listesi henüz hiç ödemesi olmayan, sadece gelecekteki
  // taksit vadeleri yüzünden var olan ayları da içerebiliyor (bkz. yukarıdaki
  // "tumAylar" birleşimi) — bu yüzden basitçe aylar[0] (en yeni anahtar)
  // seçilirse sayfa boş/ileri tarihli bir ayla açılabiliyordu. Bunun yerine
  // öncelik sırası: (1) içinde bulunulan takvim ayı listede varsa o, (2) yoksa
  // GERÇEKTEN ödeme kaydı olan en güncel ay, (3) o da yoksa (hiç ödeme
  // girilmemişse) listenin en yenisi.
  useEffect(() => {
    if (seciliAy || aylar.length === 0) return
    const simdikiAy = ayAnahtari(new Date())
    if (aylar.includes(simdikiAy)) {
      setSeciliAy(simdikiAy)
      return
    }
    const odemeAylari = [...aySatirlari.keys()].sort((a, b) => (a < b ? 1 : -1))
    setSeciliAy(odemeAylari[0] || aylar[0])
  }, [aylar, aySatirlari, seciliAy])

  const seciliSatir = seciliAy ? aySatirlari.get(seciliAy) : null

  // Seçili ayın kalem bazında dağılımı (ör. Kurs, Bire Bir, Kantin, Kitap...)
  // — kullanıcı isteğiyle eklendi: genel ay toplamının yanında, o ay hangi
  // kalemden ne kadar tahsil edildiğini de göster. Büyükten küçüğe sıralı.
  const kalemToplamlari = useMemo(() => {
    if (!seciliSatir) return []
    const map = new Map()
    for (const o of seciliSatir.odemeler) {
      map.set(o.kalem, (map.get(o.kalem) || 0) + o.tutar)
    }
    return [...map.entries()]
      .map(([kalem, tutar]) => ({ kalem, tutar }))
      .sort((a, b) => b.tutar - a.tutar)
  }, [seciliSatir])

  // "Kalem Bazında Tahsilat" kutucuklarına, kullanıcı isteğiyle, o kalemde
  // "normalde bu ay almamız gereken" (Beklenen) tutar da eklendi — GelirRaporu
  // sayfasındaki AYNI borcDetayMap verisinden, sadece seçili aya göre kalem
  // bazında toplanıyor.
  //
  // DÜZELTME (kullanıcının "iki rakam tutmayınca kafa karıştırıyor" geri
  // bildirimi üzerine): "Beklenen" borcun/taksidin VADE/DÖNEM ayına göre
  // sayılırken, "Tahsil Edilen" (kalemToplamlari) ödemenin YATTIĞI takvim
  // ayına göre sayılıyordu — bu iki rakam FARKLI zaman eksenlerinde
  // hesaplandığı için (biri "ne zaman borçlanıldı", diğeri "ne zaman nakit
  // girdi") yan yana koyulunca oranları birbiriyle karşılaştırmak yanıltıcı
  // oluyordu (GelirRaporu.jsx'in kendi "BÜYÜK HATA DÜZELTMESİ" yorumundaki ile
  // AYNI kökten sorun). Çözüm: borcDetayMap zaten her (ay, kalem) için hem
  // "beklenen" HEM DE AYNI vade bazlı mantıkla hesaplanmış "alinan" (o ayın
  // borcundan fiilen kapanan kısım, FIFO) tutuyor — bunu "borcuKapanan" olarak
  // da topluyoruz ve "Tahsilat Oranı" ARTIK borcuKapanan/beklenen üzerinden
  // hesaplanıyor (ikisi de vade bazlı, GelirRaporu'ndaki oranla birebir
  // tutarlı). "Tahsil Edilen" (nakit, takvim ayı bazlı) ayrı ve kendi başına
  // anlamlı bir rakam olarak kalmaya devam ediyor, ama artık yüzdeye dahil
  // edilmiyor — böylece oran hiçbir zaman "ödeme hangi ayda yatmış" gibi
  // alakasız bir sebepten rastgele sıçramaz/düşmez.
  const kalemKarsilastirma = useMemo(() => {
    const map = new Map() // kalem -> { tahsilEdilen, beklenen, borcuKapanan }
    for (const k of kalemToplamlari) {
      map.set(k.kalem, { tahsilEdilen: k.tutar, beklenen: 0, borcuKapanan: 0 })
    }
    if (seciliAy) {
      const ogrMap = borcDetayMap.get(seciliAy)
      if (ogrMap) {
        for (const [, kalemMap] of ogrMap) {
          for (const [kalem, kayit] of kalemMap) {
            if (!map.has(kalem)) map.set(kalem, { tahsilEdilen: 0, beklenen: 0, borcuKapanan: 0 })
            const v = map.get(kalem)
            v.beklenen += kayit.beklenen
            v.borcuKapanan += kayit.alinan
          }
        }
      }
    }
    return [...map.entries()]
      .map(([kalem, v]) => ({ kalem, ...v }))
      .sort((a, b) => b.tahsilEdilen - a.tahsilEdilen || b.beklenen - a.beklenen)
  }, [kalemToplamlari, seciliAy, borcDetayMap])

  // Bir kalem kutucuğuna tıklanınca açılan popup'ın listesi — o kalemin,
  // seçili aydaki TÜM ödemeleri (öğrenci + tarih + tutar), sayfanın genelinde
  // seçili olan tarih sıralama yönüne (siralamaYonu) göre dizilmiş.
  const secilenKalemOdemeleri = useMemo(() => {
    if (!seciliSatir || !secilenKalem) return []
    const yon = siralamaYonu === 'eskidenYeniye' ? 1 : -1
    return seciliSatir.odemeler
      .filter((o) => o.kalem === secilenKalem)
      .sort((a, b) => yon * (new Date(a.tarih) - new Date(b.tarih)) || a.ogrenciAdi.localeCompare(b.ogrenciAdi, 'tr'))
  }, [seciliSatir, secilenKalem, siralamaYonu])

  // Seçili ayda taksidi/borcu olup bunu TAM kapatmamış (hiç ödememiş ya da
  // eksik ödemiş) öğrenciler — "Tahsilat Bekleyenler" paneli. En çok borcu
  // olan en üstte.
  const tahsilatBekleyenler = useMemo(() => {
    if (!seciliAy) return []
    const ogrMap = borcDetayMap.get(seciliAy)
    if (!ogrMap) return []
    const sonuc = []
    for (const [ogrenciId, kalemMap] of ogrMap) {
      let beklenen = 0
      let alinan = 0
      const kalemler = []
      for (const [kalem, kayit] of kalemMap) {
        beklenen += kayit.beklenen
        alinan += kayit.alinan
        const kalan = kayit.beklenen - kayit.alinan
        if (kalan > 0.01) kalemler.push({ kalem, kalan })
      }
      const kalanToplam = beklenen - alinan
      if (kalanToplam > 0.01) {
        sonuc.push({
          ad: ogrenciAdMap.get(ogrenciId) || 'Bilinmeyen öğrenci',
          kalemler: kalemler.sort((a, b) => b.kalan - a.kalan),
          kalanToplam,
        })
      }
    }
    return sonuc.sort((a, b) => b.kalanToplam - a.kalanToplam || a.ad.localeCompare(b.ad, 'tr'))
  }, [seciliAy, borcDetayMap, ogrenciAdMap])

  // Aynı öğrenci bir ay içinde birden fazla ödeme yapmış olabilir (ör. hem
  // Okul taksiti hem Kantin borcu) — kullanıcı isteğiyle aynı isim alt alta
  // TEKRARLANMIYOR: öğrenci başına TEK satır, o öğrencinin o ayki ödemeleri
  // (tarih + kalem + tutar) o satırın içinde, TARİH SIRASINA göre listeleniyor.
  const ogrenciGruplari = useMemo(() => {
    if (!seciliSatir) return []
    const map = new Map()
    for (const o of seciliSatir.odemeler) {
      if (!map.has(o.ogrenciAdi)) map.set(o.ogrenciAdi, { ad: o.ogrenciAdi, toplam: 0, odemeler: [] })
      const grup = map.get(o.ogrenciAdi)
      grup.toplam += o.tutar
      grup.odemeler.push(o)
    }
    const yon = siralamaYonu === 'eskidenYeniye' ? 1 : -1
    for (const grup of map.values()) {
      grup.odemeler.sort((a, b) => yon * (new Date(a.tarih) - new Date(b.tarih)))
    }
    // Öğrenci SATIRLARININ kendisi de seçilen tarih sıralamasına göre dizilir
    // (yoksa sadece bir satırın İÇİNDEKİ ödemeler sıra değiştirir, tablo genel
    // görünümü aynı kalır ve kullanıcı bir değişiklik fark etmez) — her
    // öğrencinin, kendi içinde az önce sıralanmış ilk ödemesinin tarihi esas
    // alınır; aynı tarihe denk gelirse isme göre alfabetik sıralanır.
    return [...map.values()].sort((a, b) => {
      const fark = yon * (new Date(a.odemeler[0].tarih) - new Date(b.odemeler[0].tarih))
      return fark !== 0 ? fark : a.ad.localeCompare(b.ad, 'tr')
    })
  }, [seciliSatir, siralamaYonu])

  if (loading) return <p className="text-gray-400">Yükleniyor...</p>

  return (
    <div>
      <h1 className="text-2xl font-bold text-navy mb-2">Aylık Tahsilat</h1>
      <p className="text-sm text-gray-500 mb-6">
        Bir ayda hangi öğrencinin ne kadar ödeme yaptığını ve o ay toplam ne kadar tahsilat yapıldığını gösterir.
        Buradaki "ay", Gelir Raporu'ndaki gibi taksidin vade/dönem ayı değil — ödemenin FİİLEN YAPILDIĞI takvim
        ayıdır.
      </p>

      <div className="flex flex-wrap gap-4 mb-6">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <p className="text-sm text-gray-500 font-medium">Toplam Tahsilat (Tüm Zamanlar)</p>
          <p className="text-2xl font-bold text-navy mt-1">{paraFormat(genelToplam)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <p className="text-sm text-gray-500 font-medium">Listelenen Ay Sayısı</p>
          <p className="text-2xl font-bold text-navy mt-1">{aylar.length}</p>
        </div>
        {seciliSatir && (
          <>
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <p className="text-sm text-gray-500 font-medium capitalize">{ayEtiketi(seciliAy)} Toplamı</p>
              <p className="text-2xl font-bold text-green-600 mt-1">{paraFormat(seciliSatir.toplam)}</p>
            </div>
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <p className="text-sm text-gray-500 font-medium capitalize">{ayEtiketi(seciliAy)} Ödeyen Öğrenci</p>
              <p className="text-2xl font-bold text-blue mt-1">{ogrenciGruplari.length}</p>
            </div>
          </>
        )}
        {seciliAy && (
          <button
            type="button"
            onClick={() => setBekleyenlerAcik(true)}
            title="Listeyi görmek için tıklayın"
            className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 text-left hover:border-red-200 hover:bg-red-50/40 transition-colors"
          >
            <p className="text-sm text-gray-500 font-medium capitalize">{ayEtiketi(seciliAy)} Tahsilat Bekleyen</p>
            <p className="text-2xl font-bold text-red-600 mt-1">{tahsilatBekleyenler.length}</p>
          </button>
        )}
      </div>

      {/* Kalem Bazında Tahsilat — kullanıcı isteğiyle eklendi: o ay sadece
          genel toplam değil, hangi kalemden (Kurs, Bire Bir, Kantin, Kitap,
          Okul, Yemek, Deneme Kulübü...) ne kadar tahsil edildiği de görünsün. */}
      {seciliSatir && kalemKarsilastirma.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
          <p className="text-sm font-semibold text-gray-700 mb-1 capitalize">
            {ayEtiketi(seciliAy)} — Kalem Bazında Tahsilat
          </p>
          <p className="text-xs text-gray-400 mb-3">
            Bir kaleme tıklayın, o ayki tek tek ödemelerini (nakit olarak bu takvim ayında yatan) görün. "Beklenen"
            ve "Tahsilat Oranı", ikisi de o ayın vadesi/dönemine göre (Gelir Raporu'ndaki ile aynı mantık, ödemenin
            hangi tarihte yattığından bağımsız) hesaplanır — bu yüzden her zaman tutarlıdır. "Tahsil Edilen" ise ayrı
            bir rakamdır: sadece bu takvim ayında fiilen yatan nakit tutarı gösterir, geçmiş/gelecek ay borcu olsa
            bile — o yüzden kutudaki yüzdeyle birebir uyuşmayabilir, bu normaldir.
          </p>
          <div className="flex flex-wrap gap-3">
            {kalemKarsilastirma.map((k) => {
              const oran = k.beklenen > 0.01 ? (k.borcuKapanan / k.beklenen) * 100 : null
              const eksik = k.beklenen - k.borcuKapanan
              return (
                <button
                  key={k.kalem}
                  type="button"
                  onClick={() => k.tahsilEdilen > 0 && setSecilenKalem(k.kalem)}
                  disabled={k.tahsilEdilen <= 0}
                  className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-2.5 min-w-[180px] text-left hover:border-blue/40 hover:bg-blue-50/40 transition-colors disabled:hover:bg-gray-50 disabled:hover:border-gray-100 disabled:cursor-default"
                >
                  <p className="text-xs text-gray-500">{k.kalem}</p>
                  <p className="text-lg font-bold text-navy mt-0.5">{paraFormat(k.tahsilEdilen)}</p>
                  <p className="text-[11px] text-gray-400">Tahsil Edilen (nakit, bu ay)</p>
                  <p className="text-xs text-gray-500 mt-1.5">Beklenen: {paraFormat(k.beklenen)}</p>
                  {oran != null && (
                    <p className={`text-xs font-semibold mt-0.5 ${eksik > 0.01 ? 'text-red-600' : 'text-green-600'}`}>
                      Tahsilat Oranı: %{oran.toFixed(0)} {eksik > 0.01 ? `(${paraFormat(eksik)} eksik)` : ''}
                    </p>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6 flex flex-wrap items-center gap-x-8 gap-y-3">
        <div>
          <label className="text-sm font-medium text-gray-600 mr-3">Ay seçin:</label>
          <select
            value={seciliAy || ''}
            onChange={(e) => setSeciliAy(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm"
          >
            {aylar.map((ay) => (
              <option key={ay} value={ay}>
                {ayEtiketi(ay)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-sm font-medium text-gray-600 mr-3">Ödeme sıralaması:</label>
          <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setSiralamaYonu('yeniyeEskiye')}
              className={`px-3 py-2 text-sm font-medium ${
                siralamaYonu === 'yeniyeEskiye' ? 'bg-navy text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              Yeniden Eskiye
            </button>
            <button
              type="button"
              onClick={() => setSiralamaYonu('eskidenYeniye')}
              className={`px-3 py-2 text-sm font-medium border-l border-gray-200 ${
                siralamaYonu === 'eskidenYeniye' ? 'bg-navy text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              Eskiden Yeniye
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-auto max-h-[70vh]">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-navy text-white text-left">
              <th className="sticky top-0 bg-navy px-4 py-3 font-semibold align-bottom">Öğrenci</th>
              <th className="sticky top-0 bg-navy px-4 py-3 font-semibold align-bottom">Ödemeler (Tarih · Kalem)</th>
              <th className="sticky top-0 bg-navy px-4 py-3 font-semibold text-right align-bottom">Toplam</th>
            </tr>
          </thead>
          <tbody>
            {ogrenciGruplari.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-gray-400">
                  Bu ayda ödeme kaydı yok.
                </td>
              </tr>
            )}
            {ogrenciGruplari.map((g, i) => (
              <tr key={g.ad} className={i % 2 ? 'bg-gray-50' : ''}>
                <td className="px-4 py-2 text-gray-800 align-top whitespace-nowrap">{g.ad}</td>
                <td className="px-4 py-2 align-top">
                  <div className="flex flex-col gap-1">
                    {g.odemeler.map((o) => (
                      <div key={o.id} className="flex items-baseline justify-between gap-4">
                        <span className="text-gray-500 text-xs whitespace-nowrap">
                          {tarihFormat(o.tarih)} · {o.kalem}
                        </span>
                        <span className="text-gray-700 font-medium whitespace-nowrap">{paraFormat(o.tutar)}</span>
                      </div>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-2 text-right font-semibold text-navy align-top whitespace-nowrap">
                  {paraFormat(g.toplam)}
                </td>
              </tr>
            ))}
          </tbody>
          {ogrenciGruplari.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-gray-200 bg-gray-50 font-semibold">
                <td className="px-4 py-3 text-gray-800" colSpan={2}>
                  Toplam
                </td>
                <td className="px-4 py-3 text-right text-green-700">
                  {paraFormat(ogrenciGruplari.reduce((s, g) => s + g.toplam, 0))}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* "Tahsilat Bekleyenler" — kullanıcı isteğiyle eklendi: o ay taksidi/
          borcu olup bunu tam kapatmamış (hiç ödememiş ya da eksik ödemiş)
          öğrencileri gösterir. Sayfa açılır açılmaz görünmüyor (ekrana
          sığmıyordu) — yukarıdaki KPI kartına tıklanınca popup olarak açılır,
          GelirRaporu.jsx'teki hücre-detay popup'uyla AYNI desen. */}
      {bekleyenlerAcik && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setBekleyenlerAcik(false)}
        >
          <div
            className="bg-gray-50 rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-navy text-white px-5 py-4 rounded-t-2xl flex items-center justify-between">
              <div>
                <p className="font-semibold">Tahsilat Bekleyenler</p>
                <p className="text-xs text-white/70 capitalize">
                  {seciliAy ? `${ayEtiketi(seciliAy)} ayında` : 'Seçili ayda'} taksidi/borcu olup eksik ya da hiç
                  ödeme yapmamış öğrenciler
                </p>
              </div>
              <button
                onClick={() => setBekleyenlerAcik(false)}
                className="text-white/80 hover:text-white text-2xl leading-none"
              >
                ×
              </button>
            </div>
            <div className="p-5">
              {tahsilatBekleyenler.length === 0 ? (
                <p className="text-gray-400 text-sm text-center py-4">Bu ay için bekleyen tahsilat yok.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {tahsilatBekleyenler.map((o) => (
                    <div key={o.ad} className="bg-white border border-gray-100 rounded-xl p-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-gray-800 font-medium">{o.ad}</span>
                        <span className="text-red-600 font-semibold whitespace-nowrap">{paraFormat(o.kalanToplam)}</span>
                      </div>
                      <div className="mt-1.5 flex flex-col gap-0.5">
                        {o.kalemler.map((k) => (
                          <div key={k.kalem} className="flex items-baseline justify-between gap-3 text-xs text-gray-500">
                            <span>{k.kalem}</span>
                            <span className="whitespace-nowrap">{paraFormat(k.kalan)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Kalem detay popup'ı — kullanıcı isteğiyle eklendi: yukarıdaki Kalem
          Bazında Tahsilat kutucuklarından birine tıklanınca, o kalemin seçili
          aydaki tek tek ödemelerini (öğrenci + tarih + tutar), sayfanın genel
          tarih sıralama yönüne göre dizili gösterir. Aynı popup deseni
          (Tahsilat Bekleyenler ile aynı). */}
      {secilenKalem && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setSecilenKalem(null)}
        >
          <div
            className="bg-gray-50 rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-navy text-white px-5 py-4 rounded-t-2xl flex items-center justify-between">
              <div>
                <p className="font-semibold">{secilenKalem}</p>
                <p className="text-xs text-white/70 capitalize">
                  {ayEtiketi(seciliAy)} ayındaki tek tek ödemeler ({secilenKalemOdemeleri.length} kayıt)
                </p>
              </div>
              <button
                onClick={() => setSecilenKalem(null)}
                className="text-white/80 hover:text-white text-2xl leading-none"
              >
                ×
              </button>
            </div>
            <div className="p-5">
              {secilenKalemOdemeleri.length === 0 ? (
                <p className="text-gray-400 text-sm text-center py-4">Bu kalemde kayıt yok.</p>
              ) : (
                <>
                  <div className="flex flex-col divide-y divide-gray-100 bg-white border border-gray-100 rounded-xl overflow-hidden">
                    {secilenKalemOdemeleri.map((o) => (
                      <div key={o.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                        <div className="min-w-0">
                          <p className="text-gray-800 font-medium truncate">{o.ogrenciAdi}</p>
                          <p className="text-xs text-gray-400">{tarihFormat(o.tarih)}</p>
                        </div>
                        <span className="text-navy font-semibold whitespace-nowrap">{paraFormat(o.tutar)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between px-1 mt-3">
                    <span className="text-sm font-semibold text-gray-600">Toplam</span>
                    <span className="text-sm font-bold text-green-700">
                      {paraFormat(secilenKalemOdemeleri.reduce((s, o) => s + o.tutar, 0))}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
