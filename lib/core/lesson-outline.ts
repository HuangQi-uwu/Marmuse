/** 阅读端前置关系仅消费大纲的三个字段，独立于宿主文件与路由。 */
export interface LessonOutline {
  id: string;
  title: string;
  prerequisites: string[];
}
