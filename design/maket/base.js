// Maket uchun umumiy qism: namunaviy suratlar, sarlavha, pastki qism.
const B='https://d8j0ntlcm91z4.cloudfront.net/user_3LkeW0Gj9VTqLexS8ajNx2NnXTq/hf_20261229_';
const I={peony:'232731_cbd1f744-34b6-4ab8-818e-9c463664f350.471ab4dff62b6a81e59f1ec90ceb4e3ec883d1cd9e3a4c8847c28b674124e156.png',
roses:'232731_29ffe853-e796-4d9b-a14b-58c6d37b0a92.72b4419ad6b2a1e6704428a0501172ebc258a818426431f05237c8e2f446048d.png',
tulips:'232732_ebca92b8-77ae-4e46-a62c-c69b4c87e1e9.4b5781603b5551bce7d72196c837038cf0857bf7700827d4391ca53f1a6678a5.png',
hatbox:'232735_8057a96e-a937-40c5-a612-8aba09897a1e.7d14db30170d618b49a80e5600eae9c7b1d4dbad825316638d726ed0d5694bb4.png',
perfume:'232735_dfcf5b24-d190-4238-bdf0-4eefb2b7ccc3.69d9cfd1a48e43b3297ba6672941e0d00d31ce3dfdd7a0acacfe2516044d3cd8.png',
wood:'232733_f4f968f5-dd7a-46d5-b69b-78d6120180d6.a97b997c7af549877844eb49d373ec62c91eaee093a91512855128a2151e2467.png',
lips:'232733_4e38e555-1d24-4669-aa53-e19174f99c77.128dacea239c61065a1528464202fffdd39c632f0704eb05a3117986f802a0ac.png',
care:'232734_0b6d31e9-4015-4ed1-b46d-4b75e053bbcf.e4681d30545e14e483da54542bdba931380446839f60f854c547ec22bc316832.png',
gift:'232734_3f307d7d-5c8d-4723-8b63-805ae80c6d4a.4b78e14c839e4c97c7364b92bd15cfac3861e2a5a9c45edc00f54848a92f16fd.png',
burst:'233609_aa8b23d3-9e79-44f5-a145-54aeab301aff.06cac0dd99bb3ea43a294639c1247101927ce06980e10b4d471d3ba9bb6964b1.png',
ribbon:'233607_3fc63033-e3ae-4969-bd7e-46817c7b1689.1fe6edc07ae7dd7945f5d370ce0ad4bc6452f173ced637191799f0f7e4e9ae69.png',
petals:'233608_3f486e24-d731-46c0-9fef-1c387b325380.0d1cd55a6f9b1978fc8b1c72002a0c2b9d8d89d821532def216a33c7be5d76fb.png',
bow:'233608_5e29c6d6-5d1d-46fe-a4fc-f7d273ac0ebd.c49dd8e828d6c07f9e352d67adf1d2b1ee6f24e7442734aac47b93ec3ea50905.png',
scene:'233639_1ebc08ba-c2b6-4c21-9cea-9b2057318600.9cab4ac2a6fe7fca525a37be6ae323fa9b4a721eb87dcc54fe412dcd49182d83.jpeg',
sceneM:'233638_40ff84d6-89ce-4d07-a8fe-a81af983a510.dea3c2672df8ecc036a3fbb4340952c573ff1cb0a7b328319366e44e20066d45.jpeg',
box:'30_001614_b36a0658-8c75-4471-984a-4686ca1ddaeb.48bd4a95ca435f4ad7d6a1c397286043ae936ffc3f702b7ac6fbb64e5ca76fe6.png',
stage:'30_001619_69247604-11a9-4039-925b-4478fe9a96da.e690720d7fdd9367e027129fb6a09c4d1c945e65aed99cb8f4bd1e65696affcc.jpeg',
mixed:'30_001615_c0ae96a0-b2b4-48ff-a502-5bf90d560e0b.88b8fb4cac3f60833897ff0afaa90dd73c4f8e6f1bcc01a990bab29433bd935b.png',
citrus:'30_001615_a86b28a5-5e04-4f15-9930-5b7ead3f1384.62a3096af4d5780c34d73a4075ddec785574b563b4d1442ae2a49c9633cd1bb1.png',
cream:'30_001619_433cc6e0-a7ae-4ff7-b627-04c728aa56c9.ce8009f0c03d7fe502dc9e65005c80ec6aabf023dbeb62030dd45188b4f973de.png',
masks:'30_001619_cfbae2d8-b2ca-497c-a4a1-9ab52289d264.0af84e3043d2b88ca264b16c9c2cfc46fd8741ddd16b55e6c2e5c75c9e2e6af0.png'};
const src=k=>I[k].startsWith('30_')?B.replace('1229_','1230_')+I[k].slice(3):B+I[k];
document.querySelector('header').innerHTML=`<div class="w"><a class="logo">PADARKA UZ</a><nav><a>Gullar</a><a>Atirlar</a><a>Kosmetika</a><a>Do'kon manzili</a></nav><div class="acts"><a class="ic srch"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></a><a class="ic"><svg viewBox="0 0 24 24"><path d="M5 8h14l1 12H4zM8.5 8a3.5 3.5 0 0 1 7 0"/></svg><b>2</b></a><a class="ic menu"><svg viewBox="0 0 24 24"><path d="M4 8h16M4 16h16"/></svg></a></div></div>`;
document.querySelector('footer').innerHTML=`<div class="w"><div class="g"><div><h3>Do'kon</h3>Toshkent<br>Manzil (kiritiladi)</div><div><h3>Ish vaqti</h3>Har kuni<br>09:00 – 21:00</div><div><h3>Aloqa</h3>Telefon (kiritiladi)<br>Instagram, Telegram</div></div><div class="n">Maket: suratlar, narxlar va ish vaqti namuna uchun.</div></div><div class="big">PADARKA UZ</div>`;
document.querySelectorAll('[data-i]').forEach(e=>{e.src=src(e.dataset.i);e.alt=''});
const w=document.createTreeWalker(document.body,4);
while(w.nextNode()){const n=w.currentNode;if(n.parentNode.nodeName!=='SCRIPT')n.data=n.data.replace(/([oOgG])'/g,'$1\u2018').replace(/'/g,'\u2019')}
