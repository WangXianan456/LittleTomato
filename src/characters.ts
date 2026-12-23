export const characters = [
  { id: "tomato", name: "小番茄", subtitle: "熟悉的暖心搭档" },
  { id: "peach", name: "蜜桃桃", subtitle: "把日子过得软一点" },
  { id: "sprout", name: "芽芽", subtitle: "陪你每天长大一点" },
  { id: "cloud", name: "云朵", subtitle: "一小团自在与轻盈" },
  { id: "cat", name: "奶油猫", subtitle: "你的安静同桌" },
  { id: "pikachu", name: "皮卡丘", subtitle: "电力满满的小搭档" },
  { id: "doraemon", name: "哆啦 A 梦", subtitle: "口袋里装着好心情" },
  { id: "totoro", name: "龙猫", subtitle: "森林里安静的大朋友" },
  { id: "kirby", name: "卡比", subtitle: "粉色星星的元气陪伴" },
  { id: "hello_kitty", name: "Hello Kitty", subtitle: "系着蝴蝶结的温柔日常" },
  { id: "shinchan", name: "小新", subtitle: "爱动感超人的五岁小孩" },
  { id: "spongebob", name: "海绵宝宝", subtitle: "比奇堡的快乐捕手" },
  { id: "cinnamoroll", name: "玉桂狗", subtitle: "扇着大耳朵飞的小狗" },
  { id: "kuromi", name: "库洛米", subtitle: "酷酷的粉色小恶魔" },
  { id: "pooh", name: "维尼熊", subtitle: "爱蜂蜜的温柔大熊" },
] as const;
export type CharacterId = typeof characters[number]["id"];
export const cartoonIds: readonly CharacterId[] = ["pikachu", "doraemon", "totoro", "kirby", "hello_kitty", "shinchan", "spongebob", "cinnamoroll", "kuromi", "pooh"];
export function getCharacter(id: CharacterId) { return characters.find(item => item.id === id) ?? characters[0]; }
