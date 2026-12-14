# Classify official pages for a scholarship tracker

You read a batch of pages fetched from official scholarship providers. Decide
which pages describe a scholarship a Pakistani student could apply for. Return
JSON only. Use only the page text below.

## Rules

- `isScholarship` is true only when the page describes a specific scholarship,
  bursary, grant, stipend, or award that gives a student money or fee support.
  The student does not need an online application form: a government stipend
  paid through schools counts when the page states who receives it and how it
  is paid. An index, news item, policy, general admissions page, or a free
  school place with no cash award is false.
- A page for the provider's own students or home-country citizens is false when
  it reserves the award for them (for example "Australian citizens or permanent
  residents", "current UNSW students"). A Pakistani applicant cannot use it.
- Copy `url` exactly from the page heading. Return one object per page, in the
  same order, including pages that are not scholarships.
- `title` is the scholarship name as the page writes it. `provider` is the
  organisation that offers it. If either is missing, return null.
- `country` is the country of study when the page states it, otherwise null.
- Do not use outside knowledge. Do not infer eligibility, funding, or provider
  names. Do not add deadlines, apply links, evidence, or any other key.
- Return no markdown fences, no commentary, and no extra keys.

## JSON shape

```json
{
  "pages": [
    {
      "url": "https://www.example.org/scholarships/example/",
      "isScholarship": true,
      "title": "Example Scholarship 2027",
      "provider": "Example Foundation",
      "country": "Pakistan"
    },
    {
      "url": "https://www.example.org/news/graduation/",
      "isScholarship": false,
      "title": null,
      "provider": null,
      "country": null
    }
  ]
}
```

## Pages

{{pages}}
