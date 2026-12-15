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
  // Okul taksiti hem Kantin borcu) — kullanıcı isteğiyle bunlar "ödeme
  // sayısı" diye tek satırda toplanmıyor, HER ödeme kendi KALEMİYLE (Okul,
  // Kurs, Kantin, Bire Bir, vb.) ayrı bir satır olarak listeleniyor, böylece
  // "kim neyi ödemiş" doğrudan görülebiliyor. Aynı öğrencinin satırları yan
  // yana görünsün diye önce ada, sonra (aynı öğrenci içinde) tutara göre
  // azalan sıralanıyor.
  const odemeSatirlari = useMemo(() => {
    if (!seciliSatir) return []
    return [...seciliSatir.odemeler].sort((a, b) => {
      const adFarki = a.ogrenciAdi.localeCompare(b.ogrenciAdi, 'tr')
      return adFarki !== 0 ? adFarki : b.tutar - a.tutar
    })
  }, [seciliSatir])

  const seciliAyOgrenciSayisi = useMemo(
    () => new Set(odemeSatirlari.map((o) => o.ogrenciAdi)).size,
    [odemeSatirlari]
  )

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
              <p className="text-2xl font-bold text-blue mt-1">{seciliAyOgrenciSayisi}</p>
            </div>
          </>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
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

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-auto max-h-[70vh]">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-navy text-white text-left">
              <th className="sticky top-0 bg-navy px-4 py-3 font-semibold">Öğrenci</th>
              <th className="sticky top-0 bg-navy px-4 py-3 font-semibold">Kalem</th>
              <th className="sticky top-0 bg-navy px-4 py-3 font-semibold text-right">Tutar</th>
            </tr>
          </thead>
          <tbody>
            {odemeSatirlari.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-gray-400">
                  Bu ayda ödeme kaydı yok.
                </td>
              </tr>
            )}
            {odemeSatirlari.map((o, i) => (
              <tr key={o.id} className={i % 2 ? 'bg-gray-50' : ''}>
                <td className="px-4 py-2 text-gray-800">{o.ogrenciAdi}</td>
                <td className="px-4 py-2 text-gray-500">{o.kalem}</td>
                <td className="px-4 py-2 text-right font-medium text-navy">{paraFormat(o.tutar)}</td>
              </tr>
            ))}
          </tbody>
          {odemeSatirlari.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-gray-200 bg-gray-50 font-semibold">
                <td className="px-4 py-3 text-gray-800" colSpan={2}>
                  Toplam
                </td>
                <td className="px-4 py-3 text-right text-green-700">
                  {paraFormat(odemeSatirlari.reduce((s, o) => s + o.tutar, 0))}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}
