import { useEffect, useMemo, useState } from 'react'
import { supabase, tumSatirlariGetir } from '../lib/supabase'
import { paraFormat } from '../lib/ekstreHesap'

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
  // Tarih sıralama yönü: 'eskidenYeniye' veya 'yeniyeEskiye' — hem öğrenci
  // satırlarının genel sırasını hem de her satırın içindeki ödemelerin
  // sırasını belirler, kullanıcı isteğiyle tercih edilebilir yapıldı
  // (bkz. aşağıdaki ogrenciGruplari useMemo'su). Varsayılan: yeniyeEskiye.
  const [siralamaYonu, setSiralamaYonu] = useState('yeniyeEskiye')

  useEffect(() => {
    // ÖNEMLİ (bkz. supabase.js → tumSatirlariGetir yorumu): bu sayfa TÜM
    // ZAMANLARI ay ay listelediği için odemeler tablosunun TAMAMI gerekiyor —
    // filtresiz/sayfalamasız bir sorgu 1000 satırı geçince sessizce kesilip
    // en eski ayların kaybolmasına yol açabiliyordu (bkz. GelirRaporu.jsx'teki
    // aynı uyarı).
    tumSatirlariGetir(() =>
      supabase.from('odemeler').select('*, ogrenciler(ad_soyad)').order('tarih', { ascending: false })
    ).then(({ data }) => {
      setOdemeler(data || [])
      setLoading(false)
    })
  }, [])

  const { aylar, aySatirlari, genelToplam } = useMemo(() => {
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
    const aylar = [...map.keys()].sort((a, b) => (a < b ? 1 : -1))
    const genelToplam = odemeler.reduce((s, o) => s + (Number(o.tutar) || 0), 0)
    return { aylar, aySatirlari: map, genelToplam }
  }, [odemeler])

  // Veri geldikten sonra, henüz bir ay seçilmediyse en güncel ayı varsayılan
  // seç (aylar en yeniden en eskiye sıralı, bkz. yukarıdaki useMemo).
  useEffect(() => {
    if (!seciliAy && aylar.length > 0) setSeciliAy(aylar[0])
  }, [aylar, seciliAy])

  const seciliSatir = seciliAy ? aySatirlari.get(seciliAy) : null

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
          <p className="text-sm text-gray-500 font-medium">Ödeme Kaydı Olan Ay Sayısı</p>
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
      </div>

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
    </div>
  )
}
