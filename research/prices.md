# Nigerian price data for the village simulation

Checked on 22 December 2026. The numbers are in `prices.csv` (666 rows). Almost all rows (643) were read from the original NBS and CBN files. 20 rows come from news reports that quote NBS, and 3 could not be confirmed.

## Verdict on the seven figures you were given

| Figure | Verdict | What the source says |
|---|---|---|
| Petrol N238.11 per litre, May 2023 | Confirmed | NBS Petrol Price Watch May 2023: N238.11 national average. https://nigerianstat.gov.ng/elibrary/read/1241340 |
| Petrol above N1,200 in many places, 2026 | Partly right, too vague | NBS national average was N1,034.76 (Jan 2026) and N1,051.47 (Feb), then N1,288.54 (Mar), N1,532.93 (Apr) and N1,596.25 (May 2026, the last NBS month). So spring 2026 was well above N1,200. For December 2026 I only found single-seller prices (NNPC Abuja about N1,190, Dangote wholesale about N1,082), so "above N1,200" is not confirmed for now. |
| Naira about N460 per dollar, May 2023 | Confirmed | CBN official rate averaged N460.70 in May 2023. |
| Naira about N1,330 to 1,370 since Sep 2026 | Mostly right, now out of date | CBN monthly averages: N1,326.81 (Sep), N1,338.49 (Oct), N1,364.56 (Nov), N1,392.15 (Dec so far). The rate on 22 Dec 2026 was N1,398.09. |
| Local rice 1kg N546.76, Apr 2023 | Confirmed | NBS Selected Food Price Watch April 2023. |
| Local rice 1kg N1,905.43, May 2026 | Confirmed | NBS Selected Food Price Watch May 2026 table. |
| White garri 1kg N1,341.79 (May 2025) and N813.24 (May 2026) | Both confirmed | NBS May 2026 report, a 39.39% fall in a year. |
| Yam 1kg N2,375 (May 2025) and N2,347 (May 2026) | Both confirmed | NBS gives N2,375.40 and N2,347.09. |
| Headline inflation 17.33% (Nov 2025) and 13.92% (Nov 2026) | Confirmed, with a warning | Both are in the NBS November 2026 CPI report. But 17.33% is a revised number. When November 2025 was first published the figure was 14.45%. |
| Food inflation 14.21% (Nov 2025) and 17.94% (Nov 2026) | Confirmed | NBS November 2026 CPI report. |

Sources for the food, inflation and exchange rate rows are in the CSV.

## The rebasing caution

NBS changed how it measures inflation in February 2025. The old index used a 2009 basket and prices. The new one uses 2024 prices and 2023 spending weights. Food fell from about 52% of the basket to 40%, and transport, health and phone costs got more weight. Source: NBS "Highlights of 2024 CPI Rebasing Results", https://microdata.nigerianstat.gov.ng/index.php/catalog/154/download/1156

What this means for you:

- Inflation rates up to December 2024 (old basket) and from January 2025 (new basket) are not the same measure. A drop from 34.80% in December 2024 to the mid 20s in early 2025 is partly a change of ruler, not only cheaper living.
- NBS then revised the 2025 numbers again in January 2026, when it published December 2025. Every month from January to November 2025 went up. November 2025 moved from 14.45% to 17.33%. Source: https://nairametrics.com/2026/01/16/fresh-cpi-rebasing-lifts-nigerias-2025-inflation-higher-across-months/
- So there are two versions of 2025. The CSV uses the current NBS version and keeps two first-published figures as conflict rows.
- For the simulation, trust the naira prices of goods (rice, garri, petrol) more than the inflation percentages. Prices in naira were not rebased.

One more break to know about: palm oil was priced per "1 bottle, size not fixed" until December 2024 and per 75cl bottle from January 2025. The price drops from N2,582 to N2,330 at that point. Do not read that as a real fall.

## What the series cover

- Exchange rate: every month, May 2023 to December 2026 (CBN daily rates, averaged by month).
- Inflation, headline and food: every month, May 2023 to November 2026.
- Petrol: every month from April 2023 to May 2026 except August 2025, national and Oyo State.
- Rice, yam, garri, beans, palm oil, maize: every month from April 2023 to April 2025, then May, September and October 2025, and April and May 2026. South West zone for most months, Oyo State for four months in 2023.
- Intercity bus and okada: every month from April 2023 to April 2025 (national and Oyo), then scattered months to May 2026 from news reports.

## Main gaps

1. NBS has published no food, petrol or transport price report after May 2026 that I could find. Only the CPI runs to November 2026. So there are no item prices for June to December 2026.
2. Food prices for June to August 2025, November 2025 to March 2026: the NBS files are zips of 5.7 MB or more each, so I skipped them. Only January 2026 rice and beans were filled from a news report.
3. Transport fares after April 2025: NBS files are 6.5 to 19.7 MB each, all skipped. I used news reports, so May 2025 to May 2026 is thin and has no Oyo figures except October 2025.
4. Petrol for August 2025 is missing. September 2025 is from a news report.
5. NBS stopped publishing state by state food tables after August 2023. Since then the tables give six zones only, so the south west figures are a zone average, not Oyo, Osun or Ogun.
6. NBS does not show a publication date for the small table files from November 2024 to June 2025. Those rows say "not stated".
7. Oyo petrol is the same number (N1,038.01) for May, June and July 2025 in the NBS tables. It looks carried forward.

## Shock events a simulation could replay

1. Petrol subsidy removed, 29 May 2023. The national average went from N238.11 in May to N545.83 in June 2023. Intercity bus fares rose from N4,002 to N5,686 and okada from N465 to N619 in the same month. https://guardian.ng/news/nigerias-petrol-subsidy-removal-takes-effect-as-fuel-price-jumps-over-n500/ and https://nigerianstat.gov.ng/elibrary/read/1241352
2. Naira floated, 14 June 2023. The official rate moved from N462.88 on 9 June to N632.27 on 14 June and N770.38 by 30 June. https://nairametrics.com/2023/06/14/official-cbn-announces-unification-of-all-exchange-rate-windows/ and https://www.cbn.gov.ng/rates/ExchRateByCurrency.html
3. Second naira slide, 30 January 2024. The official rate jumped from N889.42 on 29 January to N1,356.88 on 31 January and averaged N1,504.82 in February 2024. Rice went from N1,021.79 to N1,222.97 per kg that month. https://www.cbn.gov.ng/rates/ExchRateByCurrency.html
4. Food price spike, May to June 2024. Brown beans went from N1,387.90 (April) to N2,009.23 (May) and N2,292.76 (June). Yam went from N1,322.36 to N2,021.55 in one month. https://nigerianstat.gov.ng/elibrary/read/1241520 and https://nigerianstat.gov.ng/elibrary/read/1241536
5. Petrol price jumps, 3 September and 9 October 2024, as NNPC raised pump prices when Dangote refinery petrol came to market. National average: N830.46 (August), N1,030.46 (September), N1,184.83 (October). https://nairametrics.com/2024/10/29/nnpc-raises-petrol-price-again-to-n1025-in-lagos-n1050-in-abuja and https://nigerianstat.gov.ng/elibrary/read/1241584
6. Maiduguri flood, 10 September 2024, after the Alau dam gave way. FAO counted 558,000 hectares of cropland under water across Nigeria by that date. https://reliefweb.int/report/nigeria/nigeria-floods-maiduguri-mmc-and-jere-floods-flash-update-1-10-september-2024 and https://fao.org/nigeria/news/detail-events/en/c/1710177
7. Mokwa flood, Niger State, 29 May 2025. A farm market town was submerged, with at least 161 people confirmed dead by 8 June. https://reliefweb.int/report/nigeria/nigeria-floods-mokwa-niger-state-flash-update-2-11-june-2025
8. Food price crash, mid 2025 to May 2026. This is a shock for farmers, not buyers. Brown beans fell from N2,385.15 to N1,344.93 per kg (down 43.6%) and white garri from N1,341.79 to N813.24 (down 39.4%) between May 2025 and May 2026. https://microdata.nigerianstat.gov.ng/index.php/catalog/162
9. Petrol spike, March to May 2026, linked in news reports to the Iran conflict and the Strait of Hormuz. National average: N1,051.47 (February), N1,288.54 (March), N1,532.93 (April), N1,596.25 (May). Okada fares rose more than 50% in a year. https://businesspost.ng/general/petrol-prices-in-nigeria-rise-22-55-in-march-2026-on-hormuz-closure/

## How the data was gathered

- NBS reports up to October 2024 came from the NBS e-library pages and their small table files. Later ones came from the NBS microdata catalogue.
- CBN rates came from the bank's own daily rate feed.
- News pages were read through a web reader, not downloaded.
- Total downloaded to this machine: about 33 MB. Three files went over the 5 MB guide: the CBN rate feed (8.2 MB, size not shown before download) and two NBS food report zips (5.3 and 5.4 MB), which hold the May 2026 and October 2025 tables.
- Not checked: I did not open the Guardian, Legit.ng and two allAfrica pages myself. Those rows rest on search extracts and say so in the note column.
